// Su Windows non aprire una finestra console accanto all'app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    braciere_lib::run()
}
