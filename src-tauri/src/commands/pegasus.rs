//! «Exportar a Pegasus»: escribe un `metadata.pegasus.txt` (formato de Pegasus Frontend) en la
//! carpeta de ROMs de cada sistema a partir de su gamelist, en las dos estructuras.
//!
//! El formato es texto `clave: valor`, en bloques que empiezan por `collection:` o `game:`; las
//! líneas que siguen a una clave con sangría son la continuación de su valor (en un texto, una
//! línea con solo `.` es un salto de párrafo) y `#` es un comentario.
//!
//! Si el fichero ya existe se lee y se conserva todo lo que meROMS no genera: el `launch`, el
//! `workdir`, el `shortname`, las claves desconocidas, los comentarios y los juegos que no están
//! en la gamelist. Solo se sustituyen las claves «nuestras» (`MANAGED_*`). La media no se copia:
//! `assets.*` apunta a los ficheros que ya hay, con ruta relativa al fichero si se puede.
//!
//! A mano con `export_pegasus` (Herramientas) y, si el ajuste `pegasus_auto` está activo, cada
//! vez que se guarda una gamelist (`gamelist::write_gamelist_file` llama a `write_metadata`).

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

use crate::layout::{Layout, SystemRef};
use crate::media::{self, MediaIndex};
use crate::models::system::system_full_name;
use crate::models::{Game, GameList};
use super::progress::Progress;

pub const FILE_NAME: &str = "metadata.pegasus.txt";

/// Claves de juego que genera meROMS (en minúsculas, con sus alias): se sustituyen al regenerar
const MANAGED_GAME_KEYS: &[&str] = &[
    "game", "file", "files", "sort-by", "sort_title", "sort_name", "developer", "developers",
    "publisher", "publishers", "genre", "genres", "players", "description", "release", "rating",
    "x-id", "x-source", "x-region", "x-language", "x-favorite",
];

/// Tipo de media de meROMS (campo de la gamelist) → clave `assets.*` de Pegasus, con los alias
/// de esa clave (también se sustituyen, para no dejar dos portadas). El logo sale del marquee
/// (en ES-DE la carpeta marquees guarda logos) y, si no hay, del wheel.
const ASSETS: &[(&[&str], &str, &[&str])] = &[
    (&["image"], "boxFront", &["boxfront", "box_front", "boxart2d"]),
    (&["boxback"], "boxBack", &["boxback", "box_back"]),
    (&["thumbnail"], "screenshot", &["screenshot"]),
    (&["titleshot"], "titlescreen", &["titlescreen"]),
    (&["marquee", "wheel"], "logo", &["logo", "wheel"]),
    (&["cartridge"], "cartridge", &["cartridge", "cart"]),
    (&["fanart"], "background", &["background"]),
    (&["video"], "video", &["video"]),
];

// ── Ajuste «Mantener también el fichero de Pegasus» ──────────────────────────────────────────

/// Carpeta de ROMs del perfil activo con el ajuste encendido (None = apagado). Las escrituras de
/// gamelist no reciben los ajustes: se fija al leerlos o guardarlos (como el orden). Solo cuentan
/// los sistemas de esa carpeta: las gamelists que se escriben en otros sitios (exportar a
/// dispositivo, comparar, llevar a otro perfil) no se llevan un metadata.pegasus.txt.
static AUTO_ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn set_auto(rom_root: Option<PathBuf>) {
    if let Ok(mut root) = AUTO_ROOT.lock() {
        *root = rom_root;
    }
}

fn auto_for(system: &SystemRef) -> bool {
    AUTO_ROOT.lock().ok().and_then(|r| r.clone()).is_some_and(|root| system.rom_dir.starts_with(root))
}

/// Ajuste «Medios que se exportan»: las claves de `ASSETS` desmarcadas (vacío = todas). Se fija
/// igual que el anterior; la escritura automática lo lee de aquí y la ventana lo pasa al comando.
static SKIP_ASSETS: Mutex<Vec<String>> = Mutex::new(Vec::new());

pub fn set_skip_assets(skip: Vec<String>) {
    if let Ok(mut current) = SKIP_ASSETS.lock() {
        *current = skip;
    }
}

// ── El formato ───────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
enum Item {
    /// Una línea `# …` (se conserva tal cual, en su sitio)
    Comment(String),
    /// `clave: valor`; `lines[0]` es lo que va detrás de los dos puntos y el resto, las líneas
    /// de continuación (sin la sangría)
    Entry { key: String, lines: Vec<String> },
}

impl Item {
    fn entry(key: &str, value: &str) -> Self {
        Item::Entry { key: key.to_string(), lines: vec![value.to_string()] }
    }

    /// Clave en minúsculas (Pegasus no distingue mayúsculas)
    fn key(&self) -> Option<String> {
        match self {
            Item::Entry { key, .. } => Some(key.to_lowercase()),
            Item::Comment(_) => None,
        }
    }
}

/// Un bloque: lo que va desde un `collection:`/`game:` hasta el siguiente.
/// El primero puede no empezar por ninguno de los dos (lo que haya antes, p. ej. comentarios).
type Block = Vec<Item>;

fn block_kind(block: &Block) -> Option<String> {
    block.iter().find_map(|i| i.key())
}

/// Primer valor de una clave (o de cualquiera de sus alias), sin espacios a los lados
fn first_value(block: &Block, keys: &[&str]) -> Option<String> {
    block.iter().find_map(|item| match item {
        Item::Entry { key, lines } if keys.contains(&key.to_lowercase().as_str()) => {
            lines.iter().map(|l| l.trim()).find(|l| !l.is_empty()).map(str::to_string)
        }
        _ => None,
    })
}

/// Todos los valores de una clave de lista (`files:` en varias líneas o repetida)
fn list_values(block: &Block, keys: &[&str]) -> Vec<String> {
    let mut out = Vec::new();
    for item in block {
        if let Item::Entry { key, lines } = item {
            if keys.contains(&key.to_lowercase().as_str()) {
                out.extend(lines.iter().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()));
            }
        }
    }
    out
}

fn parse(text: &str) -> Vec<Block> {
    let mut blocks: Vec<Block> = Vec::new();
    let mut current: Block = Vec::new();
    for raw in text.lines() {
        let line = raw.trim_end_matches('\r');
        if line.trim().is_empty() {
            continue;
        }
        if line.starts_with(' ') || line.starts_with('\t') {
            // Continuación del valor anterior (una sangría sin clave delante se ignora)
            if let Some(Item::Entry { lines, .. }) = current.last_mut() {
                lines.push(line.trim().to_string());
            }
            continue;
        }
        if line.starts_with('#') {
            current.push(Item::Comment(line.to_string()));
            continue;
        }
        let Some((key, value)) = line.split_once(':') else {
            // Una línea sin «clave:» no es válida en Pegasus: se guarda para no perderla
            current.push(Item::Comment(line.to_string()));
            continue;
        };
        let key = key.trim();
        let lower = key.to_lowercase();
        // Un `collection:` o `game:` abre bloque nuevo (si el actual ya tiene alguna clave)
        if (lower == "collection" || lower == "game") && current.iter().any(|i| i.key().is_some()) {
            blocks.push(std::mem::take(&mut current));
        }
        current.push(Item::entry(key, value.trim()));
    }
    if !current.is_empty() {
        blocks.push(current);
    }
    blocks
}

fn render(blocks: &[Block], newline: &str) -> String {
    let mut out = String::new();
    for (i, block) in blocks.iter().enumerate() {
        if i > 0 {
            out.push_str(newline);
        }
        for item in block {
            match item {
                Item::Comment(text) => {
                    out.push_str(text);
                    out.push_str(newline);
                }
                Item::Entry { key, lines } => {
                    out.push_str(key);
                    out.push(':');
                    if let Some(first) = lines.first().filter(|l| !l.is_empty()) {
                        out.push(' ');
                        out.push_str(first);
                    }
                    out.push_str(newline);
                    for line in lines.iter().skip(1) {
                        out.push_str("  ");
                        out.push_str(line);
                        out.push_str(newline);
                    }
                }
            }
        }
    }
    out
}

/// Un texto de varias líneas como valor de Pegasus: las líneas vacías (párrafos) pasan a «.»
fn text_lines(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for line in text.trim().lines().map(str::trim) {
        if line.is_empty() {
            if lines.last().is_some_and(|l| l != ".") {
                lines.push(".".into());
            }
        } else {
            lines.push(line.to_string());
        }
    }
    lines
}

/// Un valor de una sola línea (los saltos se vuelven espacios)
fn one_line(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

// ── De la gamelist a Pegasus ─────────────────────────────────────────────────────────────────

fn filled(value: &Option<String>) -> Option<&str> {
    value.as_deref().map(str::trim).filter(|v| !v.is_empty())
}

/// Nota de ES (0 a 1) → porcentaje de Pegasus («80%»)
fn rating(value: &str) -> Option<String> {
    let n: f64 = value.trim().parse().ok()?;
    if !n.is_finite() || n <= 0.0 {
        return None;
    }
    Some(format!("{}%", (n.min(1.0) * 100.0).round() as i64))
}

/// Fecha de ES (`19970131T000000`) → `1997-01-31`; sin mes o día (`00`) se acorta: `1997-01`, `1997`
fn release(value: &str) -> Option<String> {
    let digits: String = value.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.len() < 4 || &digits[..4] == "0000" {
        return None;
    }
    let year = &digits[..4];
    let month = digits.get(4..6).filter(|m| *m != "00");
    let day = digits.get(6..8).filter(|d| *d != "00");
    Some(match (month, day) {
        (Some(m), Some(d)) => format!("{}-{}-{}", year, m, d),
        (Some(m), None) => format!("{}-{}", year, m),
        _ => year.to_string(),
    })
}

/// Ruta de la gamelist (`./Contra.zip`) tal como se escribe y se compara en el fichero
fn file_value(game_path: &str) -> String {
    let p = game_path.replace('\\', "/");
    p.strip_prefix("./").unwrap_or(&p).to_string()
}

/// Para emparejar rutas del fichero con las de la gamelist
fn file_key(value: &str) -> String {
    file_value(value.trim()).to_lowercase()
}

/// Ruta de `to` relativa a la carpeta `from` (con «..» si hace falta). None si no hay forma:
/// en Windows, otra unidad.
fn relative_path(from: &Path, to: &Path) -> Option<String> {
    let from: Vec<Component> = from.components().collect();
    let to_parts: Vec<Component> = to.components().collect();
    // Raíz distinta (otra unidad, o una ruta relativa y otra absoluta): no hay ruta relativa
    if from.first() != to_parts.first() {
        return None;
    }
    let common = from.iter().zip(&to_parts).take_while(|(a, b)| a == b).count();
    let mut parts: Vec<String> = vec!["..".into(); from.len() - common];
    parts.extend(to_parts[common..].iter().map(|c| c.as_os_str().to_string_lossy().to_string()));
    Some(parts.join("/"))
}

/// La ruta de un fichero de media como se escribe en `assets.*`
fn asset_value(system: &SystemRef, file: &Path) -> String {
    relative_path(&system.rom_dir, file).unwrap_or_else(|| file.to_string_lossy().to_string())
}

/// Las claves de un juego que genera meROMS, en el orden en que se escriben
fn game_items(layout: &Layout, system: &SystemRef, index: &MediaIndex, game: &Game, skip: &[String]) -> Block {
    let mut items = Vec::new();
    let file = file_value(&game.path);
    let title = filled(&game.name).map(one_line).unwrap_or_else(|| {
        Path::new(&file).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| file.clone())
    });
    items.push(Item::entry("game", &title));
    items.push(Item::entry("file", &file));
    let simple = [
        ("sort-by", filled(&game.sortname).map(one_line)),
        ("developer", filled(&game.developer).map(one_line)),
        ("publisher", filled(&game.publisher).map(one_line)),
        ("genre", filled(&game.genre).map(one_line)),
        ("players", filled(&game.players).map(one_line)),
        ("release", filled(&game.releasedate).and_then(release)),
        ("rating", filled(&game.rating).and_then(rating)),
    ];
    for (key, value) in simple {
        if let Some(value) = value {
            items.push(Item::entry(key, &value));
        }
    }
    if let Some(desc) = filled(&game.desc) {
        let lines = text_lines(desc);
        if !lines.is_empty() {
            items.push(Item::Entry { key: "description".into(), lines });
        }
    }
    for (fields, key, _) in ASSETS {
        // Un tipo desmarcado no se escribe; sus claves siguen siendo nuestras, así que si el
        // fichero ya las tenía desaparecen (`is_managed_game_key` no mira lo desmarcado)
        if skip.iter().any(|s| s == key) {
            continue;
        }
        let found = fields.iter().find_map(|field| {
            let kind = media::kind_for_field(field)?;
            super::media_kinds::current_file(layout, system, index, game, kind)
        });
        if let Some(path) = found {
            items.push(Item::entry(&format!("assets.{}", key), &asset_value(system, &path)));
        }
    }
    let extra = [
        ("x-id", filled(&game.id).map(one_line)),
        ("x-source", filled(&game.source).map(one_line)),
        ("x-region", filled(&game.region).map(one_line)),
        ("x-language", filled(&game.lang).map(one_line)),
        ("x-favorite", (filled(&game.favorite) == Some("true")).then(|| "true".to_string())),
    ];
    for (key, value) in extra {
        if let Some(value) = value {
            items.push(Item::entry(key, &value));
        }
    }
    items
}

/// ¿Es una clave que genera meROMS? (para quitarla del bloque antiguo antes de poner la nueva)
fn is_managed_game_key(key: &str) -> bool {
    if MANAGED_GAME_KEYS.contains(&key) {
        return true;
    }
    key.strip_prefix("assets.")
        .is_some_and(|asset| ASSETS.iter().any(|(_, _, aliases)| aliases.contains(&asset)))
}

fn is_hidden(game: &Game) -> bool {
    filled(&game.hidden) == Some("true")
}

/// ¿Existe el fichero de una entrada (`file:`), relativa a la carpeta del sistema o absoluta?
fn file_exists(system: &SystemRef, value: &str) -> bool {
    system.rom_dir.join(value.trim()).exists()
}

/// Une lo que había en una lista de la colección (`files`, `ignore-files`) con lo nuestro:
/// lo nuestro primero (sin repetir) y, de lo de antes, solo lo que no es un juego de la gamelist
/// y sigue existiendo (una ROM renombrada o borrada no se queda para siempre).
fn merged_list(system: &SystemRef, ours: Vec<String>, before: Vec<String>, gamelist_files: &HashSet<String>) -> Vec<String> {
    let mut seen: HashSet<String> = HashSet::new();
    let mut out: Vec<String> = ours.into_iter().filter(|v| seen.insert(file_key(v))).collect();
    for value in before {
        let key = file_key(&value);
        if !gamelist_files.contains(&key) && file_exists(system, &value) && seen.insert(key) {
            out.push(value);
        }
    }
    out
}

/// Construye el fichero entero a partir de la gamelist y de lo que ya había (`existing`)
fn build(layout: &Layout, system: &SystemRef, gamelist: &GameList, existing: &str, skip: &[String]) -> (Vec<Block>, usize) {
    let index = MediaIndex::build(layout, system);
    let mut blocks = parse(existing);
    let gamelist_files: HashSet<String> = gamelist.games.iter().map(|g| file_key(&g.path)).collect();
    let visible: Vec<&Game> = gamelist.games.iter().filter(|g| !is_hidden(g)).collect();
    let hidden: Vec<&Game> = gamelist.games.iter().filter(|g| is_hidden(g)).collect();

    // La colección: la primera del fichero; si no hay, una nueva con el nombre del sistema
    let collection_at = match blocks.iter().position(|b| block_kind(b).as_deref() == Some("collection")) {
        Some(i) => i,
        None => {
            let name = system_full_name(&system.name).unwrap_or(&system.name);
            // Detrás de lo que hubiera antes del primer bloque (comentarios sueltos)
            let at = usize::from(blocks.first().is_some_and(|b| block_kind(b).is_none()));
            blocks.insert(at, vec![Item::entry("collection", name)]);
            at
        }
    };
    {
        let collection = &mut blocks[collection_at];
        let files = merged_list(
            system,
            visible.iter().map(|g| file_value(&g.path)).collect(),
            list_values(collection, &["file", "files"]),
            &gamelist_files,
        );
        let ignored = merged_list(
            system,
            hidden.iter().map(|g| file_value(&g.path)).collect(),
            list_values(collection, &["ignore-file", "ignore-files"]),
            &gamelist_files,
        );
        collection.retain(|i| !matches!(i.key().as_deref(), Some("file" | "files" | "ignore-file" | "ignore-files")));
        // `files:` en varias líneas: la primera vacía y un fichero por línea
        if !files.is_empty() {
            let mut lines = vec![String::new()];
            lines.extend(files);
            collection.push(Item::Entry { key: "files".into(), lines });
        }
        if !ignored.is_empty() {
            let mut lines = vec![String::new()];
            lines.extend(ignored);
            collection.push(Item::Entry { key: "ignore-files".into(), lines });
        }
    }

    // Los juegos que ya había, por su fichero
    let mut old_games: HashMap<String, usize> = HashMap::new();
    for (i, block) in blocks.iter().enumerate() {
        if block_kind(block).as_deref() == Some("game") {
            if let Some(file) = first_value(block, &["file", "files"]) {
                old_games.entry(file_key(&file)).or_insert(i);
            }
        }
    }

    // Cada juego visible: sus claves nuevas y, detrás, lo que tuviera y no generamos nosotros
    // (una ruta repetida en la gamelist sale una sola vez)
    let mut new_games: Vec<Block> = Vec::new();
    let mut done: HashSet<String> = HashSet::new();
    for game in &visible {
        if !done.insert(file_key(&game.path)) {
            continue;
        }
        let mut block = game_items(layout, system, &index, game, skip);
        if let Some(&i) = old_games.get(&file_key(&game.path)) {
            block.extend(blocks[i].iter().filter(|item| !item.key().is_some_and(|k| is_managed_game_key(&k))).cloned());
        }
        new_games.push(block);
    }

    // Fuera los bloques de juego de la gamelist (los nuevos van al final) y los de ficheros que
    // ya no existen; los demás (juegos que la gamelist no tiene) se quedan
    let mut out: Vec<Block> = Vec::new();
    for (i, block) in blocks.into_iter().enumerate() {
        let file = (block_kind(&block).as_deref() == Some("game")).then(|| first_value(&block, &["file", "files"])).flatten();
        let drop = file.is_some_and(|f| gamelist_files.contains(&file_key(&f)) || !file_exists(system, &f));
        if i == collection_at || !drop {
            out.push(block);
        }
    }
    let count = new_games.len();
    out.extend(new_games);
    (out, count)
}

/// Resultado de escribir el fichero de un sistema
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Written {
    pub games: usize,
    /// false = el fichero ya estaba igual y no se ha tocado
    pub changed: bool,
}

/// Escribe (o actualiza) el `metadata.pegasus.txt` de un sistema; `skip` = medios desmarcados
pub fn write_metadata(layout: &Layout, system: &SystemRef, gamelist: &GameList, skip: &[String]) -> Result<Written, String> {
    let path = system.rom_dir.join(FILE_NAME);
    let bytes = match fs::read(&path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(e) => return Err(format!("Failed to read {}: {}", FILE_NAME, e)),
    };
    // Pegasus lee UTF-8: un fichero en otra codificación no se toca (se perdería lo que tiene)
    let existing = String::from_utf8(bytes.clone()).map_err(|_| format!("{} is not UTF-8: left untouched", FILE_NAME))?;
    let bom = existing.starts_with('\u{feff}');
    let text = existing.trim_start_matches('\u{feff}');
    // Se respetan los finales de línea que ya tuviera (nuevo: \n)
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };

    let (blocks, games) = build(layout, system, gamelist, text, skip);
    let mut content = String::new();
    if bom {
        content.push('\u{feff}');
    }
    content.push_str(&render(&blocks, newline));

    if content.as_bytes() == bytes.as_slice() {
        return Ok(Written { games, changed: false });
    }
    // Por un temporal renombrado encima: nunca queda medio fichero
    let tmp = path.with_extension("txt.tmp");
    fs::write(&tmp, &content).map_err(|e| format!("Failed to write {}: {}", FILE_NAME, e))?;
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Failed to write {}: {}", FILE_NAME, e)
    })?;
    Ok(Written { games, changed: true })
}

/// La escritura automática (tras guardar una gamelist): un fallo no estropea el guardado
pub fn write_after_save(layout: &Layout, system: &SystemRef, gamelist: &GameList) {
    if auto_for(system) {
        let skip = SKIP_ASSETS.lock().map(|s| s.clone()).unwrap_or_default();
        if let Err(e) = write_metadata(layout, system, gamelist, &skip) {
            eprintln!("Pegasus metadata for {}: {}", system.name, e);
        }
    }
}

// ── Comando ──────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Default)]
pub struct PegasusExport {
    /// Sistemas cuyo fichero se ha escrito o ya estaba al día
    pub systems: usize,
    pub changed: usize,
    pub games: usize,
    /// «sistema: error»
    pub errors: Vec<String>,
    pub stopped: bool,
}

#[tauri::command(async)]
pub fn export_pegasus(
    app: tauri::AppHandle,
    system_paths: Vec<String>,
    skip_assets: Vec<String>,
    task: Option<String>,
) -> Result<PegasusExport, String> {
    let layout = super::active_layout(&app)?;
    let progress = Progress::new(&app, task);
    let mut result = PegasusExport::default();
    let total = system_paths.len();
    for (i, system_path) in system_paths.iter().enumerate() {
        if progress.cancelled() {
            result.stopped = true;
            break;
        }
        let system = SystemRef::from_rom_dir(system_path);
        progress.step("writing", i + 1, total, &system.name);
        let written = super::gamelist::read_gamelist(&layout, &system).and_then(|gl| write_metadata(&layout, &system, &gl, &skip_assets));
        match written {
            Ok(w) => {
                result.systems += 1;
                result.games += w.games;
                result.changed += usize::from(w.changed);
            }
            Err(e) => result.errors.push(format!("{}: {}", system.name, e)),
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::EsdePaths;

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, b"x").unwrap();
    }

    fn game(path: &str, name: &str) -> Game {
        Game { path: path.into(), name: Some(name.into()), ..Default::default() }
    }

    fn read(system: &SystemRef) -> String {
        fs::read_to_string(system.rom_dir.join(FILE_NAME)).unwrap()
    }

    #[test]
    fn values_are_converted() {
        assert_eq!(rating("0.8").as_deref(), Some("80%"));
        assert_eq!(rating("0"), None);
        assert_eq!(release("19970131T000000").as_deref(), Some("1997-01-31"));
        assert_eq!(release("19970000T000000").as_deref(), Some("1997"));
        assert_eq!(release(""), None);
        assert_eq!(text_lines("Uno\ndos\n\n\nTres"), vec!["Uno", "dos", ".", "Tres"]);
    }

    #[test]
    fn relative_paths_go_up_when_needed() {
        assert_eq!(relative_path(Path::new("/a/roms/nes"), Path::new("/a/roms/nes/covers/x.png")).as_deref(), Some("covers/x.png"));
        assert_eq!(
            relative_path(Path::new("/a/roms/nes"), Path::new("/a/ES-DE/downloaded_media/nes/covers/x.png")).as_deref(),
            Some("../../ES-DE/downloaded_media/nes/covers/x.png")
        );
    }

    #[test]
    fn classic_writes_games_media_and_leaves_hidden_ones_out() {
        let tmp = tempfile::tempdir().unwrap();
        let system = SystemRef::from_rom_dir(tmp.path().join("nes"));
        touch(&system.rom_dir.join("Contra.zip"));
        touch(&system.rom_dir.join("covers/Contra.png"));
        let mut contra = game("./Contra.zip", "Contra");
        contra.image = Some("./covers/Contra.png".into());
        contra.desc = Some("Primera línea\n\nSegundo párrafo".into());
        contra.rating = Some("0.7".into());
        contra.favorite = Some("true".into());
        contra.id = Some("123".into());
        contra.source = Some("ScreenScraper".into());
        let mut secret = game("./Secret.zip", "Secret");
        secret.hidden = Some("true".into());
        let gl = GameList { games: vec![contra, secret], ..Default::default() };

        let w = write_metadata(&Layout::Classic, &system, &gl, &[]).unwrap();
        assert_eq!(w, Written { games: 1, changed: true });
        let text = read(&system);
        assert!(text.starts_with("collection: Nintendo Entertainment System\nfiles:\n  Contra.zip\nignore-files:\n  Secret.zip\n"));
        assert!(text.contains("game: Contra\nfile: Contra.zip\n"));
        assert!(text.contains("rating: 70%\n"));
        assert!(text.contains("description: Primera línea\n  .\n  Segundo párrafo\n"));
        assert!(text.contains("assets.boxFront: covers/Contra.png\n"));
        assert!(text.contains("x-id: 123\nx-source: ScreenScraper\n"));
        assert!(text.contains("x-favorite: true\n"));
        assert!(!text.contains("game: Secret"));

        // Sin cambios, no se reescribe
        let again = write_metadata(&Layout::Classic, &system, &gl, &[]).unwrap();
        assert!(!again.changed);
    }

    #[test]
    fn esde_media_is_relative_to_the_rom_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let layout = Layout::Esde(EsdePaths { home: tmp.path().join("ES-DE"), media_root: tmp.path().join("ES-DE/downloaded_media") });
        let system = SystemRef::from_rom_dir(tmp.path().join("ROMs/snes"));
        touch(&system.rom_dir.join("Mario.sfc"));
        touch(&tmp.path().join("ES-DE/downloaded_media/snes/screenshots/Mario.png"));
        let gl = GameList { games: vec![game("./Mario.sfc", "Mario")], ..Default::default() };
        write_metadata(&layout, &system, &gl, &[]).unwrap();
        assert!(read(&system).contains("assets.screenshot: ../../ES-DE/downloaded_media/snes/screenshots/Mario.png\n"));
    }

    #[test]
    fn what_meroms_does_not_write_is_kept() {
        let tmp = tempfile::tempdir().unwrap();
        let system = SystemRef::from_rom_dir(tmp.path().join("nes"));
        fs::create_dir_all(&system.rom_dir).unwrap();
        touch(&system.rom_dir.join("Extra.zip"));
        let before = "# Mi biblioteca\r\n\
            collection: Mi NES\r\n\
            shortname: nes\r\n\
            launch: fceux \"{file.path}\"\r\n\
            files:\r\n  Contra.zip\r\n  Extra.zip\r\n\
            \r\n\
            game: Contra viejo\r\n\
            file: Contra.zip\r\n\
            developer: Otro\r\n\
            launch: otro \"{file.path}\"\r\n\
            x-notes: mío\r\n\
            assets.box_front: viejo.png\r\n\
            \r\n\
            game: Extra\r\n\
            file: Extra.zip\r\n\
            \r\n\
            game: Renombrado\r\n\
            file: Ya no existe.zip\r\n";
        fs::write(system.rom_dir.join(FILE_NAME), before).unwrap();
        let mut contra = game("./Contra.zip", "Contra");
        contra.developer = Some("Konami".into());
        let gl = GameList { games: vec![contra], ..Default::default() };
        write_metadata(&Layout::Classic, &system, &gl, &[]).unwrap();

        let text = read(&system);
        // Finales de línea y comentario respetados; colección con su nombre, shortname y launch
        assert!(text.starts_with("# Mi biblioteca\r\ncollection: Mi NES\r\nshortname: nes\r\nlaunch: fceux \"{file.path}\"\r\nfiles:\r\n  Contra.zip\r\n  Extra.zip\r\n"));
        // El juego: lo nuestro sustituido, lo suyo conservado
        assert!(text.contains("game: Contra\r\nfile: Contra.zip\r\ndeveloper: Konami\r\nlaunch: otro \"{file.path}\"\r\nx-notes: mío\r\n"));
        assert!(!text.contains("Otro") && !text.contains("viejo"));
        // Un juego que no está en la gamelist se queda
        assert!(text.contains("game: Extra\r\nfile: Extra.zip\r\n"));
        // Uno cuyo fichero ya no existe, fuera
        assert!(!text.contains("Ya no existe"));
    }

    #[test]
    fn unchecked_media_is_not_written_and_is_removed_from_the_file() {
        let tmp = tempfile::tempdir().unwrap();
        let system = SystemRef::from_rom_dir(tmp.path().join("nes"));
        touch(&system.rom_dir.join("Contra.zip"));
        touch(&system.rom_dir.join("covers/Contra.png"));
        touch(&system.rom_dir.join("videos/Contra.mp4"));
        let before = "game: Contra\nfile: Contra.zip\nassets.video: viejo.mp4\nx-notes: mío\n";
        fs::write(system.rom_dir.join(FILE_NAME), before).unwrap();
        let mut contra = game("./Contra.zip", "Contra");
        contra.image = Some("./covers/Contra.png".into());
        contra.video = Some("./videos/Contra.mp4".into());
        let gl = GameList { games: vec![contra], ..Default::default() };

        write_metadata(&Layout::Classic, &system, &gl, &["video".to_string()]).unwrap();
        let text = read(&system);
        // El vídeo desmarcado ni se escribe ni se queda el que había; lo demás, igual
        assert!(!text.contains("assets.video"));
        assert!(text.contains("assets.boxFront: covers/Contra.png\n"));
        assert!(text.contains("x-notes: mío\n"));

        // Marcado otra vez, vuelve
        write_metadata(&Layout::Classic, &system, &gl, &[]).unwrap();
        assert!(read(&system).contains("assets.video: videos/Contra.mp4\n"));
    }

    #[test]
    fn saving_a_gamelist_rewrites_the_file_only_when_the_setting_is_on() {
        let tmp = tempfile::tempdir().unwrap();
        let system = SystemRef::from_rom_dir(tmp.path().join("nes"));
        fs::create_dir_all(&system.rom_dir).unwrap();
        let gl = GameList { games: vec![game("./a.zip", "A")], ..Default::default() };
        super::super::gamelist::write_gamelist_no_backup(&Layout::Classic, &system, &gl).unwrap();
        assert!(!system.rom_dir.join(FILE_NAME).exists());
        // Con el ajuste para otra carpeta (la biblioteca es otra), tampoco
        set_auto(Some(tmp.path().join("otra")));
        super::super::gamelist::write_gamelist_no_backup(&Layout::Classic, &system, &gl).unwrap();
        assert!(!system.rom_dir.join(FILE_NAME).exists());
        // La raíz es la carpeta temporal de este test: las gamelists de otros tests no cuentan
        set_auto(Some(tmp.path().to_path_buf()));
        let saved = super::super::gamelist::write_gamelist_no_backup(&Layout::Classic, &system, &gl);
        set_auto(None);
        saved.unwrap();
        assert!(read(&system).contains("game: A\nfile: a.zip\n"));
    }

    #[test]
    fn a_file_that_is_not_utf8_is_left_alone() {
        let tmp = tempfile::tempdir().unwrap();
        let system = SystemRef::from_rom_dir(tmp.path().join("nes"));
        fs::create_dir_all(&system.rom_dir).unwrap();
        fs::write(system.rom_dir.join(FILE_NAME), b"collection: Espa\xf1a\n").unwrap();
        let gl = GameList { games: vec![game("./a.zip", "A")], ..Default::default() };
        assert!(write_metadata(&Layout::Classic, &system, &gl, &[]).is_err());
        assert_eq!(fs::read(system.rom_dir.join(FILE_NAME)).unwrap(), b"collection: Espa\xf1a\n");
    }
}
