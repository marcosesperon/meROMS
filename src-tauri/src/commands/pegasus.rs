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
//!
//! Con un «destino de Pegasus» en el perfil (el equipo donde corre Pegasus, que puede no ser
//! este) también se escribe el `launch:` de cada sistema: RetroArch con un núcleo o un comando
//! propio. Entonces el `launch` de la colección pasa a ser nuestro (salvo «sin comando»).

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;

use crate::launch::config::LaunchConfig;
use crate::layout::{Layout, SystemRef};
use crate::media::{self, MediaIndex};
use crate::models::profile::{system_key, PegasusTarget};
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

/// Lo que decide el usuario sobre el fichero
#[derive(Debug, Clone, Default)]
pub struct Options {
    /// Ajuste «Medios que se exportan»: las claves de `ASSETS` desmarcadas (vacío = todas)
    pub skip: Vec<String>,
    /// Destino de Pegasus del perfil activo (None = no se escriben comandos)
    pub target: Option<PegasusTarget>,
}

/// Las opciones de la escritura automática: se fijan igual que la carpeta de arriba. La ventana
/// pasa los medios al comando, que lee el destino de los ajustes.
static AUTO_OPTIONS: Mutex<Options> = Mutex::new(Options { skip: Vec::new(), target: None });

pub fn set_options(options: Options) {
    if let Ok(mut current) = AUTO_OPTIONS.lock() {
        *current = options;
    }
}

// ── Comando de lanzamiento ───────────────────────────────────────────────────────────────────

const ANDROID_ACTIVITY: &str = "com.retroarch.browser.retroactivity.RetroActivityFuture";
const FLATPAK: &str = "flatpak run org.libretro.RetroArch";

/// Un núcleo de RetroArch de un sistema: su nombre en ES-DE y el del fichero sin `_libretro`
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct PegasusCore {
    pub label: String,
    pub core: String,
}

/// La copia de `es_systems.xml` que lleva meROMS (los nombres de núcleo son los mismos en todos
/// los sistemas operativos; cambia la extensión)
fn bundled_config() -> Option<&'static LaunchConfig> {
    static CONFIG: OnceLock<Option<LaunchConfig>> = OnceLock::new();
    CONFIG.get_or_init(|| LaunchConfig::load(None).ok()).as_ref()
}

/// El núcleo de un comando de ES-DE (`%CORE_RETROARCH%/genesis_plus_gx_libretro.dylib` → `genesis_plus_gx`)
fn core_of_command(command: &str) -> Option<String> {
    let rest = command.split("%CORE_RETROARCH%").nth(1)?.trim_start_matches(['/', '\\']);
    let file = rest.split_whitespace().next()?;
    let (stem, _) = file.split_once("_libretro")?;
    (!stem.is_empty()).then(|| stem.to_string())
}

/// Los núcleos de RetroArch que ES-DE usa para un sistema, en su orden (el primero, el propuesto)
fn cores_for(system: &str) -> Vec<PegasusCore> {
    let mut out: Vec<PegasusCore> = Vec::new();
    if let Some(def) = bundled_config().and_then(|c| c.system(system)) {
        for command in &def.commands {
            if let Some(core) = core_of_command(&command.command) {
                if !out.iter().any(|c| c.core == core) {
                    out.push(PegasusCore { label: command.label.clone(), core });
                }
            }
        }
    }
    out
}

/// Entre comillas si lleva espacios (Pegasus respeta las comillas al partir el comando)
fn quoted(text: &str) -> String {
    if text.contains(char::is_whitespace) {
        format!("\"{}\"", text)
    } else {
        text.to_string()
    }
}

/// RetroArch con un núcleo en el equipo de destino, en líneas (las siguientes, de continuación).
/// En escritorio basta el nombre corto del núcleo: RetroArch lo busca en su carpeta de núcleos.
fn retroarch_lines(target: &PegasusTarget, core: &str) -> Vec<String> {
    let program = target.retroarch.trim();
    if target.platform == "android" {
        return vec![
            "am start".into(),
            format!("-n {}/{}", program, ANDROID_ACTIVITY),
            "-e ROM \"{file.path}\"".into(),
            format!("-e LIBRETRO /data/data/{}/cores/{}_libretro_android.so", program, core),
            format!("-e CONFIGFILE /storage/emulated/0/Android/data/{}/files/retroarch.cfg", program),
            "--activity-clear-task".into(),
            "--activity-clear-top".into(),
            "--activity-no-history".into(),
        ];
    }
    let program = if target.platform == "linux" && program == "flatpak" { FLATPAK.to_string() } else { quoted(program) };
    vec![format!("{} -L {}_libretro \"{{file.path}}\"", program, core)]
}

/// El `launch:` de un sistema con el destino; None = no se escribe (se respeta el que haya)
fn launch_lines(target: &PegasusTarget, system: &str) -> Option<Vec<String>> {
    let choice = target.systems.get(&system_key(system));
    let value = choice.map(|c| c.value.trim()).unwrap_or("");
    match choice.map(|c| c.kind.as_str()) {
        Some("none") => None,
        Some("custom") => {
            let lines: Vec<String> = value.lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect();
            (!lines.is_empty()).then_some(lines)
        }
        Some("core") if !value.is_empty() => Some(retroarch_lines(target, value)),
        // Sin elección: el núcleo propuesto (si ES-DE no tiene ninguno, sin comando)
        _ => cores_for(system).first().map(|c| retroarch_lines(target, &c.core)),
    }
}

/// Parte un comando como Pegasus: por espacios, respetando lo que va entre comillas
fn tokens(command: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut any = false;
    for c in command.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                any = true;
            }
            c if c.is_whitespace() && !quoted => {
                if any {
                    out.push(std::mem::take(&mut current));
                    any = false;
                }
            }
            c => {
                current.push(c);
                any = true;
            }
        }
    }
    if any {
        out.push(current);
    }
    out
}

/// Equipo, RetroArch y núcleo de un comando de RetroArch, solo si al regenerarlo sale el mismo
/// (si lleva algo más, como otro `--config`, no se reconoce y queda como comando propio)
fn recognize(command: &str) -> Option<(PegasusTarget, String)> {
    let parts = tokens(command);
    let guess = if parts.first().map(String::as_str) == Some("am") {
        let app = parts.iter().position(|t| t == "-n").and_then(|i| parts.get(i + 1))?.split('/').next()?.to_string();
        let lib = parts.iter().position(|t| t == "LIBRETRO").and_then(|i| parts.get(i + 1))?;
        let core = lib.rsplit('/').next()?.strip_suffix("_libretro_android.so")?.to_string();
        (PegasusTarget { platform: "android".into(), retroarch: app, ..Default::default() }, core)
    } else {
        let at = parts.iter().position(|t| t == "-L")?;
        let file = parts.get(at + 1)?.rsplit(['/', '\\']).next()?;
        let core = file.split_once("_libretro").map(|(stem, _)| stem).unwrap_or(file).to_string();
        let program = parts[..at].join(" ");
        let (platform, retroarch) = if program == FLATPAK {
            ("linux", "flatpak".to_string())
        } else if program.to_lowercase().ends_with(".exe") {
            ("windows", program)
        } else if program.contains(".app/") {
            ("macos", program)
        } else {
            ("linux", program)
        };
        (PegasusTarget { platform: platform.into(), retroarch, ..Default::default() }, core)
    };
    (tokens(&retroarch_lines(&guess.0, &guess.1).join(" ")) == parts).then_some(guess)
}

/// Un destino deducido de los `launch:` de colección que ya hay (`(sistema, líneas)`): equipo y
/// RetroArch del primero reconocido; por sistema, su núcleo o, si no se reconoce (u otro equipo),
/// el comando tal cual como propio. Sin ningún `launch` ⇒ None; sin ninguno reconocido, el
/// equipo queda vacío (la ventana pone el suyo por defecto).
fn propose(launches: &[(String, Vec<String>)]) -> Option<PegasusTarget> {
    if launches.is_empty() {
        return None;
    }
    let recognized: Vec<Option<(PegasusTarget, String)>> = launches.iter().map(|(_, lines)| recognize(&lines.join(" "))).collect();
    let mut target = recognized.iter().flatten().next().map(|(t, _)| t.clone()).unwrap_or_default();
    for ((system, lines), found) in launches.iter().zip(&recognized) {
        let choice = match found {
            Some((t, core)) if t.platform == target.platform && t.retroarch == target.retroarch => {
                crate::models::profile::PegasusLaunch { kind: "core".into(), value: core.clone() }
            }
            _ => crate::models::profile::PegasusLaunch {
                kind: "custom".into(),
                value: lines.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n"),
            },
        };
        target.systems.insert(system_key(system), choice);
    }
    Some(target)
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

/// La ruta de un fichero de media como se escribe en `assets.*`. Con el fichero pensado para
/// otro equipo (`for_this_device` false) solo sirve lo que viaja con las ROMs: lo que está dentro
/// de la carpeta madre de la de ROMs (`<sistema>` → `<ROMs>` → su madre, como una SD con `ROMs/`
/// y `ES-DE/` al lado), así que como mucho dos `..`; lo demás (otra unidad, `~/ES-DE` de este
/// equipo) no existiría allí: None.
fn asset_value(system: &SystemRef, file: &Path, for_this_device: bool) -> Option<String> {
    match relative_path(&system.rom_dir, file) {
        Some(rel) if for_this_device || rel.split('/').take_while(|p| *p == "..").count() <= 2 => Some(rel),
        Some(_) => None,
        None => for_this_device.then(|| file.to_string_lossy().to_string()),
    }
}

/// Las claves de un juego que genera meROMS, en el orden en que se escriben
/// (el segundo valor: medios que se han quedado fuera por no poder ir con ruta relativa)
fn game_items(layout: &Layout, system: &SystemRef, index: &MediaIndex, game: &Game, options: &Options) -> (Block, usize) {
    let mut items = Vec::new();
    let mut left_out = 0;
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
        if options.skip.iter().any(|s| s == key) {
            continue;
        }
        let found = fields.iter().find_map(|field| {
            let kind = media::kind_for_field(field)?;
            super::media_kinds::current_file(layout, system, index, game, kind)
        });
        if let Some(path) = found {
            match asset_value(system, &path, options.target.is_none()) {
                Some(value) => items.push(Item::entry(&format!("assets.{}", key), &value)),
                None => left_out += 1,
            }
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
    (items, left_out)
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

/// Construye el fichero entero a partir de la gamelist y de lo que ya había (`existing`).
/// Devuelve los bloques, los juegos escritos y los medios que se han quedado fuera.
fn build(layout: &Layout, system: &SystemRef, gamelist: &GameList, existing: &str, options: &Options) -> (Vec<Block>, usize, usize) {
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
        // El comando del destino sustituye al `launch` de la colección, justo detrás del nombre
        if let Some(lines) = options.target.as_ref().and_then(|t| launch_lines(t, &system.name)) {
            collection.retain(|i| i.key().as_deref() != Some("launch"));
            let at = collection.iter().position(|i| i.key().as_deref() == Some("collection")).map_or(0, |i| i + 1);
            collection.insert(at, Item::Entry { key: "launch".into(), lines });
        }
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
    let mut left_out = 0;
    for game in &visible {
        if !done.insert(file_key(&game.path)) {
            continue;
        }
        let (mut block, missed) = game_items(layout, system, &index, game, options);
        left_out += missed;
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
    (out, count, left_out)
}

/// Resultado de escribir el fichero de un sistema
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Written {
    pub games: usize,
    /// false = el fichero ya estaba igual y no se ha tocado
    pub changed: bool,
    /// Medios no escritos: el fichero es para otro equipo y solo podían ir con ruta absoluta
    pub skipped_media: usize,
}

/// Escribe (o actualiza) el `metadata.pegasus.txt` de un sistema
pub fn write_metadata(layout: &Layout, system: &SystemRef, gamelist: &GameList, options: &Options) -> Result<Written, String> {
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

    let (blocks, games, skipped_media) = build(layout, system, gamelist, text, options);
    let mut content = String::new();
    if bom {
        content.push('\u{feff}');
    }
    content.push_str(&render(&blocks, newline));

    if content.as_bytes() == bytes.as_slice() {
        return Ok(Written { games, changed: false, skipped_media });
    }
    // Por un temporal renombrado encima: nunca queda medio fichero
    let tmp = path.with_extension("txt.tmp");
    fs::write(&tmp, &content).map_err(|e| format!("Failed to write {}: {}", FILE_NAME, e))?;
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Failed to write {}: {}", FILE_NAME, e)
    })?;
    Ok(Written { games, changed: true, skipped_media })
}

/// La escritura automática (tras guardar una gamelist): un fallo no estropea el guardado
pub fn write_after_save(layout: &Layout, system: &SystemRef, gamelist: &GameList) {
    if auto_for(system) {
        let options = AUTO_OPTIONS.lock().map(|o| o.clone()).unwrap_or_default();
        if let Err(e) = write_metadata(layout, system, gamelist, &options) {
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
    /// Medios no escritos por no poder ir con ruta relativa (con destino de Pegasus)
    pub skipped_media: usize,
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
    // El destino, de los ajustes (la ventana lo guarda en el perfil antes de exportar)
    let settings = super::settings::get_settings(app.clone())?;
    let options = Options { skip: skip_assets, target: settings.active_profile().and_then(|p| p.pegasus_target.clone()) };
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
        let written = super::gamelist::read_gamelist(&layout, &system).and_then(|gl| write_metadata(&layout, &system, &gl, &options));
        match written {
            Ok(w) => {
                result.systems += 1;
                result.games += w.games;
                result.changed += usize::from(w.changed);
                result.skipped_media += w.skipped_media;
            }
            Err(e) => result.errors.push(format!("{}: {}", system.name, e)),
        }
    }
    Ok(result)
}

/// Los núcleos de RetroArch de cada sistema (por nombre de carpeta), para el asistente
#[tauri::command(async)]
pub fn pegasus_cores(system_names: Vec<String>) -> HashMap<String, Vec<PegasusCore>> {
    system_names.into_iter().map(|name| {
        let cores = cores_for(&name);
        (name, cores)
    }).collect()
}

/// El `launch` de la colección de un fichero que ya existe (None = sin fichero o sin `launch`)
fn collection_launch(system: &SystemRef) -> Option<Vec<String>> {
    let text = fs::read_to_string(system.rom_dir.join(FILE_NAME)).ok()?;
    let blocks = parse(text.trim_start_matches('\u{feff}'));
    let collection = blocks.iter().find(|b| block_kind(b).as_deref() == Some("collection"))?;
    collection.iter().find_map(|item| match item {
        Item::Entry { key, lines } if key.eq_ignore_ascii_case("launch") => Some(lines.clone()),
        _ => None,
    })
}

/// Destino propuesto a partir de los `launch` de los ficheros que ya hay (por si venían de una
/// exportación anterior); None si ninguno tiene
#[tauri::command(async)]
pub fn pegasus_proposal(system_paths: Vec<String>) -> Option<PegasusTarget> {
    let launches: Vec<(String, Vec<String>)> = system_paths
        .iter()
        .map(SystemRef::from_rom_dir)
        .filter_map(|system| collection_launch(&system).map(|lines| (system.name.clone(), lines)))
        .collect();
    propose(&launches)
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

        let w = write_metadata(&Layout::Classic, &system, &gl, &Options::default()).unwrap();
        assert_eq!(w, Written { games: 1, changed: true, skipped_media: 0 });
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
        let again = write_metadata(&Layout::Classic, &system, &gl, &Options::default()).unwrap();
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
        write_metadata(&layout, &system, &gl, &Options::default()).unwrap();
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
        write_metadata(&Layout::Classic, &system, &gl, &Options::default()).unwrap();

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

        write_metadata(&Layout::Classic, &system, &gl, &Options { skip: vec!["video".to_string()], target: None }).unwrap();
        let text = read(&system);
        // El vídeo desmarcado ni se escribe ni se queda el que había; lo demás, igual
        assert!(!text.contains("assets.video"));
        assert!(text.contains("assets.boxFront: covers/Contra.png\n"));
        assert!(text.contains("x-notes: mío\n"));

        // Marcado otra vez, vuelve
        write_metadata(&Layout::Classic, &system, &gl, &Options::default()).unwrap();
        assert!(read(&system).contains("assets.video: videos/Contra.mp4\n"));
    }

    fn target(platform: &str, retroarch: &str) -> PegasusTarget {
        PegasusTarget { platform: platform.into(), retroarch: retroarch.into(), ..Default::default() }
    }

    fn choice(kind: &str, value: &str) -> crate::models::profile::PegasusLaunch {
        crate::models::profile::PegasusLaunch { kind: kind.into(), value: value.into() }
    }

    #[test]
    fn the_command_depends_on_the_target_device() {
        assert_eq!(
            retroarch_lines(&target("windows", r"C:\RetroArch-Win64\retroarch.exe"), "genesis_plus_gx"),
            vec![r#"C:\RetroArch-Win64\retroarch.exe -L genesis_plus_gx_libretro "{file.path}""#]
        );
        assert_eq!(
            retroarch_lines(&target("macos", "/Applications/RetroArch.app/Contents/MacOS/RetroArch"), "snes9x"),
            vec![r#"/Applications/RetroArch.app/Contents/MacOS/RetroArch -L snes9x_libretro "{file.path}""#]
        );
        assert_eq!(
            retroarch_lines(&target("linux", "flatpak"), "snes9x"),
            vec![r#"flatpak run org.libretro.RetroArch -L snes9x_libretro "{file.path}""#]
        );
        assert_eq!(
            retroarch_lines(&target("windows", r"D:\Mis juegos\retroarch.exe"), "snes9x")[0],
            r#""D:\Mis juegos\retroarch.exe" -L snes9x_libretro "{file.path}""#
        );
        let android = retroarch_lines(&target("android", "com.retroarch.aarch64"), "genesis_plus_gx");
        assert_eq!(android[0], "am start");
        assert!(android.contains(&"-n com.retroarch.aarch64/com.retroarch.browser.retroactivity.RetroActivityFuture".to_string()));
        assert!(android.contains(&r#"-e ROM "{file.path}""#.to_string()));
        assert!(android.contains(&"-e LIBRETRO /data/data/com.retroarch.aarch64/cores/genesis_plus_gx_libretro_android.so".to_string()));
        assert!(android.contains(&"-e CONFIGFILE /storage/emulated/0/Android/data/com.retroarch.aarch64/files/retroarch.cfg".to_string()));
    }

    #[test]
    fn es_de_proposes_the_cores_of_each_system() {
        assert_eq!(core_of_command("%EMULATOR_RETROARCH% -L %CORE_RETROARCH%/genesis_plus_gx_libretro.dylib %ROM%").as_deref(), Some("genesis_plus_gx"));
        assert_eq!(core_of_command(r"%EMULATOR_RETROARCH% -L %CORE_RETROARCH%\opera_libretro.dll %ROM%").as_deref(), Some("opera"));
        assert_eq!(core_of_command("%EMULATOR_MEDNAFEN% -force_module sms %ROM%"), None);
        let cores = cores_for("mastersystem");
        assert_eq!(cores.first().map(|c| c.core.as_str()), Some("genesis_plus_gx"));
        assert!(cores.iter().any(|c| c.core == "picodrive"));
    }

    #[test]
    fn the_target_writes_the_collection_launch_and_keeps_the_games_own() {
        let tmp = tempfile::tempdir().unwrap();
        let system = SystemRef::from_rom_dir(tmp.path().join("mastersystem"));
        touch(&system.rom_dir.join("Alex Kidd.zip"));
        let before = "collection: SMS\nlaunch: viejo {file.path}\n\ngame: Alex Kidd\nfile: Alex Kidd.zip\nlaunch: propio {file.path}\n";
        fs::write(system.rom_dir.join(FILE_NAME), before).unwrap();
        let gl = GameList { games: vec![game("./Alex Kidd.zip", "Alex Kidd")], ..Default::default() };

        // Sin elección: el núcleo propuesto, en el equipo de destino
        let mut options = Options { skip: vec![], target: Some(target("linux", "retroarch")) };
        write_metadata(&Layout::Classic, &system, &gl, &options).unwrap();
        let text = read(&system);
        assert!(text.starts_with("collection: SMS\nlaunch: retroarch -L genesis_plus_gx_libretro \"{file.path}\"\n"));
        assert!(!text.contains("viejo"));
        assert!(text.contains("launch: propio {file.path}\n"));

        // Comando propio en varias líneas
        let t = options.target.as_mut().unwrap();
        t.systems.insert("mastersystem".into(), choice("custom", "mi-emu\n--rapido {file.path}"));
        write_metadata(&Layout::Classic, &system, &gl, &options).unwrap();
        assert!(read(&system).contains("launch: mi-emu\n  --rapido {file.path}\n"));

        // «Sin comando»: se respeta el que haya
        fs::write(system.rom_dir.join(FILE_NAME), before).unwrap();
        options.target.as_mut().unwrap().systems.insert("mastersystem".into(), choice("none", ""));
        write_metadata(&Layout::Classic, &system, &gl, &options).unwrap();
        assert!(read(&system).contains("launch: viejo {file.path}\n"));
    }

    #[test]
    fn with_a_target_absolute_media_is_left_out_and_counted() {
        let tmp = tempfile::tempdir().unwrap();
        let system = SystemRef::from_rom_dir(tmp.path().join("nes"));
        touch(&system.rom_dir.join("Contra.zip"));
        touch(&system.rom_dir.join("covers/Contra.png"));
        let mut contra = game("./Contra.zip", "Contra");
        contra.image = Some("./covers/Contra.png".into());
        let index = MediaIndex::build(&Layout::Classic, &system);
        // Otra raíz: relativa a una carpeta que no comparte el principio de la ruta
        let elsewhere = SystemRef::from_rom_dir("relativa/nes");
        let with_target = Options { skip: vec![], target: Some(target("android", "com.retroarch")) };
        let (items, left_out) = game_items(&Layout::Classic, &elsewhere, &index, &contra, &with_target);
        assert_eq!(left_out, 1);
        assert!(!items.iter().any(|i| i.key().is_some_and(|k| k.starts_with("assets."))));
        let (items, left_out) = game_items(&Layout::Classic, &elsewhere, &index, &contra, &Options::default());
        assert_eq!(left_out, 0);
        assert!(items.iter().any(|i| i.key().as_deref() == Some("assets.boxfront")));

        // Relativa: vale lo que está junto a la carpeta de ROMs (dos «..» como mucho), no más arriba
        let sd = Path::new("/Volumes/SD/ROMs/nes");
        let system = SystemRef::from_rom_dir(sd);
        assert_eq!(
            asset_value(&system, Path::new("/Volumes/SD/ES-DE/downloaded_media/nes/covers/x.png"), false).as_deref(),
            Some("../../ES-DE/downloaded_media/nes/covers/x.png")
        );
        assert_eq!(asset_value(&system, Path::new("/Users/yo/ES-DE/downloaded_media/nes/covers/x.png"), false), None);
        assert!(asset_value(&system, Path::new("/Users/yo/ES-DE/downloaded_media/nes/covers/x.png"), true).is_some());
    }

    #[test]
    fn a_previous_launch_is_proposed_again() {
        let ours = retroarch_lines(&target("android", "com.retroarch"), "picodrive");
        let launches = vec![
            ("mastersystem".to_string(), ours),
            ("snes".to_string(), vec!["am start -n otra.app/x -e ROM {file.path}".to_string()]),
            ("nes".to_string(), vec![r#"retroarch -L nestopia_libretro --verbose "{file.path}""#.to_string()]),
        ];
        let proposal = propose(&launches).unwrap();
        assert_eq!((proposal.platform.as_str(), proposal.retroarch.as_str()), ("android", "com.retroarch"));
        assert_eq!(proposal.systems["mastersystem"], choice("core", "picodrive"));
        assert_eq!(proposal.systems["snes"], choice("custom", "am start -n otra.app/x -e ROM {file.path}"));
        assert_eq!(proposal.systems["nes"].kind, "custom");
        // Uno de escritorio también se reconoce
        let desk = propose(&[("nes".to_string(), vec![r#""C:\Retro Arch\retroarch.exe" -L nestopia_libretro "{file.path}""#.to_string()])]).unwrap();
        assert_eq!((desk.platform.as_str(), desk.retroarch.as_str()), ("windows", r"C:\Retro Arch\retroarch.exe"));
        assert_eq!(desk.systems["nes"], choice("core", "nestopia"));
        assert!(propose(&[]).is_none());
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
        assert!(write_metadata(&Layout::Classic, &system, &gl, &Options::default()).is_err());
        assert_eq!(fs::read(system.rom_dir.join(FILE_NAME)).unwrap(), b"collection: Espa\xf1a\n");
    }
}
