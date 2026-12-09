//! Títulos que trajo el scraper, se aplicaran o no.
//!
//! Con «Qué actualiza el scraper» en «solo si está vacío», el título casi nunca se aplica: al
//! añadir ROMs ya se pone uno sacado del nombre del fichero. Así que el scraper encuentra el
//! juego, baja los medios y su nombre se pierde; para usarlo después había que volver a scrapear.
//! Aquí se guarda cada vez que un scraper encuentra el juego, y Renombrar lo usa con la fuente
//! «Título del scraper» sin preguntar a nadie.
//!
//! Igual que las marcas de «no encontrado» (`scrape_misses.rs`), vive en meROMS
//! (`scraped_titles.json` en la carpeta de datos de la app) con la ruta absoluta de la ROM como
//! clave; renombrar, mover, CHD y deshacer lo llevan a la ruta nueva (`remap`), quitar el juego
//! lo borra (`forget`).

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::layout::strip_dot_slash;

/// El título de un juego según el scraper que lo encontró
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScrapedTitle {
    pub title: String,
    /// Quién lo dio: "screenscraper", "thegamesdb", "launchbox" o "arcadeitalia"
    pub source: String,
    /// Cuándo (segundos Unix)
    pub at: i64,
}

// ---------- Almacén ----------

type Store = HashMap<String, ScrapedTitle>;

static STORE_FILE: OnceLock<PathBuf> = OnceLock::new();
static STORE: Mutex<Option<Store>> = Mutex::new(None);

/// Al arrancar: dónde vive el fichero (carpeta de datos de la app)
pub fn init(app: &tauri::AppHandle) {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = STORE_FILE.set(dir.join(FILE_NAME));
    }
}

/// Nombre del fichero (el estado guardado del sistema mira cuándo cambia)
pub const FILE_NAME: &str = "scraped_titles.json";

/// Ejecuta `f` con los títulos en memoria (cargándolos la primera vez); si `f` devuelve `true`
/// (ha cambiado algo), se guarda el fichero
fn with_store<T>(f: impl FnOnce(&mut Store) -> (T, bool)) -> Result<T, String> {
    let mut guard = STORE.lock().unwrap_or_else(|e| e.into_inner());
    let store = guard.get_or_insert_with(|| {
        STORE_FILE
            .get()
            .and_then(|f| fs::read_to_string(f).ok())
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    });
    let (out, changed) = f(store);
    if changed {
        save(store)?;
    }
    Ok(out)
}

fn save(store: &Store) -> Result<(), String> {
    let Some(file) = STORE_FILE.get() else { return Ok(()) };
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string(store).map_err(|e| e.to_string())?;
    // Por un temporal: una lectura a la vez nunca ve el fichero a medias
    let tmp = file.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("Failed to save {}: {}", file.display(), e))?;
    fs::rename(&tmp, file).map_err(|e| format!("Failed to save {}: {}", file.display(), e))
}

/// Clave de un juego: ruta absoluta de su ROM, con `/` (igual que en `game_status`)
fn key(rom_dir: &Path, game_path: &str) -> String {
    rom_dir.join(strip_dot_slash(game_path)).to_string_lossy().replace('\\', "/")
}

// ---------- Lógica (sin Tauri, para poder probarla) ----------

/// Apunta el título de un juego. true = ha cambiado algo (si es el mismo no hace falta guardar)
fn remember_in(store: &mut Store, key: String, title: &str, source: &str, at: i64) -> bool {
    let title = title.trim();
    if title.is_empty() {
        return false;
    }
    if store.get(&key).is_some_and(|t| t.title == title && t.source == source) {
        return false;
    }
    store.insert(key, ScrapedTitle { title: title.to_string(), source: source.to_string(), at });
    true
}

fn titles_in(store: &Store, rom_dir: &Path, game_paths: &[String]) -> HashMap<String, String> {
    game_paths
        .iter()
        .filter_map(|p| store.get(&key(rom_dir, p)).map(|t| (p.clone(), t.title.clone())))
        .collect()
}

fn remap_in(store: &mut Store, moves: &[(String, String)]) -> bool {
    let mut changed = false;
    for (old, new) in moves {
        if old == new {
            continue;
        }
        if let Some(title) = store.remove(old) {
            store.insert(new.clone(), title);
            changed = true;
        }
    }
    changed
}

fn forget_in(store: &mut Store, keys: &[String]) -> bool {
    keys.iter().fold(false, |changed, k| store.remove(k).is_some() || changed)
}

// ---------- Para el scraper, Renombrar y las operaciones que cambian rutas ----------

/// Un scraper encontró el juego y trae este título (se aplique o no al juego)
pub fn remember(rom_dir: &Path, game_path: &str, title: Option<&str>, source: &str) {
    let Some(title) = title else { return };
    let k = key(rom_dir, game_path);
    let at = chrono::Utc::now().timestamp();
    let _ = with_store(|store| ((), remember_in(store, k, title, source, at)));
}

/// Los títulos guardados de unos juegos de un sistema, por ruta de juego (solo los que tienen)
pub fn titles_of(rom_dir: &Path, game_paths: &[String]) -> HashMap<String, String> {
    with_store(|store| (titles_in(store, rom_dir, game_paths), false)).unwrap_or_default()
}

/// Juegos renombrados o movidos (rutas de juego `./x` de cada sistema): el título los sigue
pub fn remap(from: &Path, to: &Path, moves: &[(String, String)]) {
    let moves: Vec<(String, String)> = moves.iter().map(|(o, n)| (key(from, o), key(to, n))).collect();
    let _ = with_store(|store| ((), remap_in(store, &moves)));
}

/// Juegos quitados de la gamelist: su título se olvida
pub fn forget(rom_dir: &Path, game_paths: &[String]) {
    let keys: Vec<String> = game_paths.iter().map(|p| key(rom_dir, p)).collect();
    let _ = with_store(|store| ((), forget_in(store, &keys)));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn se_guarda_el_titulo_y_se_lee_por_ruta_de_juego() {
        let mut store = Store::new();
        let dir = Path::new("/roms/snes");
        assert!(remember_in(&mut store, key(dir, "./smw.sfc"), " Super Mario World ", "screenscraper", 1));
        // Lo mismo otra vez no cambia nada; vacío no se guarda
        assert!(!remember_in(&mut store, key(dir, "smw.sfc"), "Super Mario World", "screenscraper", 2));
        assert!(!remember_in(&mut store, key(dir, "./b.sfc"), "  ", "screenscraper", 2));
        let found = titles_in(&store, dir, &paths(&["./smw.sfc", "./b.sfc"]));
        assert_eq!(found.len(), 1);
        assert_eq!(found["./smw.sfc"], "Super Mario World");
    }

    #[test]
    fn el_titulo_sigue_al_juego_y_se_olvida_al_quitarlo() {
        let mut store = Store::new();
        let dir = Path::new("/roms/nes");
        remember_in(&mut store, key(dir, "./Billiard (En).nes"), "Billiard", "launchbox", 1);
        let moves = vec![(key(dir, "./Billiard (En).nes"), key(Path::new("/roms/fds"), "./Billiard.nes"))];
        assert!(remap_in(&mut store, &moves));
        assert!(titles_in(&store, dir, &paths(&["./Billiard (En).nes"])).is_empty());
        let fds = Path::new("/roms/fds");
        assert_eq!(titles_in(&store, fds, &paths(&["./Billiard.nes"]))["./Billiard.nes"], "Billiard");
        assert!(forget_in(&mut store, &[key(fds, "./Billiard.nes")]));
        assert!(store.is_empty());
    }
}
