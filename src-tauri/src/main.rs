// Pas de console en version publiée sous Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(windows)]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--system-cleanup")) {
        let args: Vec<_> = std::env::args_os().skip(2).collect();
        let [bits] = args.as_slice() else {
            std::process::exit(87)
        };
        let result = cleanpeak_platform::cleanup::elevated(&bits.to_string_lossy());
        std::process::exit(match result {
            Ok(()) => 0,
            Err(e) => e.raw_os_error().unwrap_or(1),
        })
    }
    cleanpeak_lib::run()
}
