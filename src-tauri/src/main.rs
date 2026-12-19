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
    #[cfg(windows)]
    if let Some(mode @ ("--startup-on" | "--startup-off")) = std::env::args_os()
        .nth(1)
        .as_deref()
        .and_then(std::ffi::OsStr::to_str)
    {
        let args: Vec<_> = std::env::args_os().skip(2).collect();
        let [token] = args.as_slice() else {
            std::process::exit(87)
        };
        let result =
            cleanpeak_platform::startup::elevated(&token.to_string_lossy(), mode == "--startup-on");
        std::process::exit(if result.is_ok() { 0 } else { 1 });
    }
    cleanpeak_lib::run()
}
