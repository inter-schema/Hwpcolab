// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let mut args = std::env::args().skip(1);
    if let Some(first) = args.next() {
        match first.as_str() {
            "-h" | "--help" => {
                println!(
                    "HOP-Claw {} — 로컬 AI 한글(HWP/HWPX) 협업 스튜디오\n\n사용법:\n  hop-claw [문서.hwp | 문서.hwpx]\n\n옵션:\n  -h, --help     도움말 출력\n  -V, --version  버전 정보 출력",
                    env!("CARGO_PKG_VERSION")
                );
                return;
            }
            "-V" | "--version" => {
                println!("hop-claw {}", env!("CARGO_PKG_VERSION"));
                return;
            }
            _ => {}
        }
    }
    hop_claw_lib::run();
}
