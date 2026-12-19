//! Entretien Windows. Seul l'identifiant d'une recette fermée traverse l'IPC.
use serde::Serialize;
use std::{io, sync::atomic::AtomicBool};

#[derive(Debug, Serialize)]
pub struct Task {
    pub id: &'static str,
    pub elevated: bool,
    pub available: bool,
    pub minutes: u32,
}

#[derive(Clone, Debug, Serialize)]
pub struct Progress {
    pub id: &'static str,
    pub step: usize,
    pub steps: usize,
}

#[derive(Debug, Serialize)]
pub struct Outcome {
    pub id: &'static str,
    pub ok: bool,
    pub code: Option<u32>,
    pub detail: &'static str,
}

pub fn list() -> io::Result<Vec<Task>> {
    #[cfg(windows)]
    {
        let dir = win::system_dir()?;
        Ok(engine::catalog(|exe| dir.join(exe).is_file()))
    }
    #[cfg(not(windows))]
    Err(io::ErrorKind::Unsupported.into())
}

pub fn run(id: &str, cancel: &AtomicBool, progress: impl FnMut(Progress)) -> io::Result<Outcome> {
    #[cfg(windows)]
    {
        let dir = win::system_dir()?;
        // Vérifier toute la chaîne avant la première élévation.
        if engine::catalog(|exe| dir.join(exe).is_file())
            .iter()
            .any(|task| task.id == id && !task.available)
        {
            return Err(io::ErrorKind::Unsupported.into());
        }
        engine::execute(id, cancel, progress, |step, deadline| {
            win::launch(&dir, step, cancel, deadline)
        })
    }
    #[cfg(not(windows))]
    {
        let _ = (id, cancel, progress);
        Err(io::ErrorKind::Unsupported.into())
    }
}

#[cfg(any(windows, test))]
mod engine {
    use super::*;
    use std::{
        process::{Child, Command, Stdio},
        sync::atomic::Ordering,
        thread,
        time::{Duration, Instant},
    };

    #[derive(Clone, Copy, Debug, PartialEq)]
    pub(super) enum Step {
        Dns,
        Restore,
        Verify,
        Optimize,
        Cleanup,
    }

    impl Step {
        pub(super) fn exe(self) -> &'static str {
            match self {
                Self::Dns => "ipconfig.exe",
                Self::Restore | Self::Cleanup => "Dism.exe",
                Self::Verify => "sfc.exe",
                Self::Optimize => "defrag.exe",
            }
        }

        // La lettre provient exclusivement de GetSystemDirectoryW.
        pub(super) fn args(self, drive: char) -> Vec<String> {
            match self {
                Self::Dns => vec!["/flushdns".into()],
                Self::Verify => vec!["/scannow".into()],
                Self::Optimize => vec![format!("{drive}:"), "/O".into()],
                Self::Restore | Self::Cleanup => vec![
                    "/Online".into(),
                    "/Cleanup-Image".into(),
                    if self == Self::Restore {
                        "/RestoreHealth"
                    } else {
                        "/StartComponentCleanup"
                    }
                    .into(),
                    "/NoRestart".into(),
                ],
            }
        }
    }

    struct Recipe {
        id: &'static str,
        steps: &'static [Step],
        minutes: u32,
        limit: u64,
    }

    const RECIPES: &[Recipe] = &[
        Recipe {
            id: "dns",
            steps: &[Step::Dns],
            minutes: 1,
            limit: 120,
        },
        Recipe {
            id: "repair",
            steps: &[Step::Restore, Step::Verify],
            minutes: 45,
            limit: 10800,
        },
        Recipe {
            id: "optimize",
            steps: &[Step::Optimize],
            minutes: 30,
            limit: 7200,
        },
        Recipe {
            id: "components",
            steps: &[Step::Cleanup],
            minutes: 20,
            limit: 7200,
        },
    ];

    pub(super) fn catalog(exists: impl Fn(&str) -> bool) -> Vec<Task> {
        RECIPES
            .iter()
            .map(|r| Task {
                id: r.id,
                elevated: true,
                minutes: r.minutes,
                available: r.steps.iter().all(|s| exists(s.exe())),
            })
            .collect()
    }

    #[derive(Debug, PartialEq)]
    pub(super) enum End {
        Exit(u32),
        Refused,
        Cancelled,
        Timeout,
    }

    pub(super) fn interrupted(cancel: &AtomicBool, deadline: Instant) -> Option<End> {
        if cancel.load(Ordering::Acquire) {
            Some(End::Cancelled)
        } else if Instant::now() >= deadline {
            Some(End::Timeout)
        } else {
            None
        }
    }

    pub(super) fn execute(
        id: &str,
        cancel: &AtomicBool,
        mut progress: impl FnMut(Progress),
        mut launch: impl FnMut(Step, Instant) -> io::Result<End>,
    ) -> io::Result<Outcome> {
        let recipe = RECIPES
            .iter()
            .find(|r| r.id == id)
            .ok_or(io::ErrorKind::InvalidInput)?;
        let deadline = Instant::now() + Duration::from_secs(recipe.limit);
        let outcome = |ok, code, detail| Outcome {
            id: recipe.id,
            ok,
            code,
            detail,
        };
        for (i, &step) in recipe.steps.iter().enumerate() {
            let end = if let Some(end) = interrupted(cancel, deadline) {
                end
            } else {
                progress(Progress {
                    id: recipe.id,
                    step: i + 1,
                    steps: recipe.steps.len(),
                });
                match interrupted(cancel, deadline) {
                    Some(end) => end,
                    None => launch(step, deadline)?,
                }
            };
            match end {
                // ERROR_SUCCESS uniquement. 3010 nécessite un redémarrage avant la suite.
                End::Exit(0) => (),
                End::Exit(3010) if matches!(step, Step::Restore | Step::Cleanup) => {
                    return Ok(outcome(false, Some(3010), "reboot_required"))
                }
                End::Exit(code) => return Ok(outcome(false, Some(code), "failed")),
                End::Refused => return Ok(outcome(false, None, "refused")),
                End::Cancelled => return Ok(outcome(false, None, "cancelled")),
                End::Timeout => return Ok(outcome(false, None, "timeout")),
            }
        }
        // SFC ne documente pas de verdict d'intégrité par code de sortie.
        if recipe.steps.last() == Some(&Step::Verify) {
            return Ok(outcome(false, Some(0), "unverified"));
        }
        Ok(outcome(true, Some(0), "completed"))
    }

    pub(super) trait Process {
        fn poll(&mut self) -> io::Result<Option<u32>>;
        fn stop(&mut self) -> io::Result<()>;
    }

    pub(super) fn wait(
        process: &mut impl Process,
        cancel: &AtomicBool,
        deadline: Instant,
    ) -> io::Result<End> {
        loop {
            if let Some(reason) = interrupted(cancel, deadline) {
                if process.poll()?.is_none() {
                    process.stop()?;
                }
                return Ok(reason);
            }
            if let Some(code) = process.poll()? {
                return Ok(End::Exit(code));
            }
            thread::sleep(Duration::from_millis(50));
        }
    }

    impl Process for Child {
        fn poll(&mut self) -> io::Result<Option<u32>> {
            self.try_wait()?
                .map(|s| {
                    s.code()
                        .map(|c| c as u32)
                        .ok_or_else(|| io::Error::other("process terminated by signal"))
                })
                .transpose()
        }
        fn stop(&mut self) -> io::Result<()> {
            self.kill()?;
            self.wait().map(|_| ())
        }
    }

    // Déjà administrateur : vider les deux tubes en continu, sans conserver de
    // données personnelles ni attendre un EOF éventuellement hérité par un tiers.
    pub(super) fn direct(
        cmd: &mut Command,
        cancel: &AtomicBool,
        deadline: Instant,
    ) -> io::Result<End> {
        let mut child = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()?;
        let mut out = child.stdout.take().unwrap();
        let mut err = child.stderr.take().unwrap();
        let result = (|| {
            thread::Builder::new().spawn(move || io::copy(&mut out, &mut io::sink()))?;
            thread::Builder::new().spawn(move || io::copy(&mut err, &mut io::sink()))?;
            wait(&mut child, cancel, deadline)
        })();
        if result.is_err() {
            let _ = child.stop();
        }
        result
    }
}

#[cfg(windows)]
pub(crate) mod win {
    use super::{engine::*, *};
    use std::{
        ffi::{OsStr, OsString},
        os::windows::{
            ffi::{OsStrExt, OsStringExt},
            io::{AsRawHandle, FromRawHandle, OwnedHandle},
            process::CommandExt,
        },
        path::{Path, PathBuf},
        process::Command,
        sync::Mutex,
        time::Instant,
    };
    use windows_sys::Win32::{
        Foundation::{ERROR_CANCELLED, WAIT_OBJECT_0, WAIT_TIMEOUT},
        System::{
            Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
            Threading::{
                GetExitCodeProcess, TerminateProcess, WaitForSingleObject, CREATE_NO_WINDOW,
            },
        },
        UI::{
            Shell::{
                IsUserAnAdmin, ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC,
                SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
            },
            WindowsAndMessaging::SW_HIDE,
        },
    };

    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemDirectoryW(buffer: *mut u16, size: u32) -> u32;
    }

    pub(crate) fn system_dir() -> io::Result<PathBuf> {
        let mut buf = vec![0u16; 32768];
        // SAFETY: taille en unités UTF-16 du tampon modifiable.
        let n = unsafe { GetSystemDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
        if n == 0 {
            return Err(io::Error::last_os_error());
        }
        if n >= buf.len() || n < 3 || !matches!(buf[0], 65..=90 | 97..=122) || buf[1..3] != [58, 92]
        {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(PathBuf::from(OsString::from_wide(&buf[..n])))
    }

    struct Elevated(OwnedHandle);
    impl Process for Elevated {
        fn poll(&mut self) -> io::Result<Option<u32>> {
            let h = self.0.as_raw_handle();
            let mut code = 0;
            // SAFETY: handle possédé et valide jusqu'au retour.
            unsafe {
                match WaitForSingleObject(h, 0) {
                    WAIT_TIMEOUT => Ok(None),
                    WAIT_OBJECT_0 if GetExitCodeProcess(h, &mut code) != 0 => Ok(Some(code)),
                    _ => Err(io::Error::last_os_error()),
                }
            }
        }
        fn stop(&mut self) -> io::Result<()> {
            let h = self.0.as_raw_handle();
            // SAFETY: uniquement le processus créé par runas pour cette étape.
            unsafe {
                if TerminateProcess(h, 1) == 0 {
                    return Err(io::Error::last_os_error());
                }
                match WaitForSingleObject(h, 5000) {
                    WAIT_OBJECT_0 => Ok(()),
                    WAIT_TIMEOUT => Err(io::ErrorKind::TimedOut.into()),
                    _ => Err(io::Error::last_os_error()),
                }
            }
        }
    }

    fn wide(s: &OsStr) -> Vec<u16> {
        s.encode_wide().chain([0]).collect()
    }

    // ShellExecuteExW ne fournit pas de tubes de sortie. Le handle et le code
    // de retour font foi, jamais le texte localisé d'une console.
    fn elevate(dir: &Path, file: &Path, args: &[String]) -> io::Result<Elevated> {
        let dir = wide(dir.as_os_str());
        let file = wide(file.as_os_str());
        let args = wide(OsStr::new(&args.join(" ")));
        let verb = wide(OsStr::new("runas"));
        let mut info = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
            lpVerb: verb.as_ptr(),
            lpDirectory: dir.as_ptr(),
            lpFile: file.as_ptr(),
            lpParameters: args.as_ptr(),
            nShow: SW_HIDE,
            ..Default::default()
        };
        // SAFETY: tampons terminés par NUL et vivants pendant l'appel synchrone.
        // On capture l'erreur avant de libérer COM sur le même thread.
        unsafe {
            let hr = CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32);
            if hr < 0 {
                return Err(io::Error::from_raw_os_error(hr));
            }
            let ok = ShellExecuteExW(&mut info);
            let error = io::Error::last_os_error();
            CoUninitialize();
            if ok == 0 {
                return Err(error);
            }
            if info.hProcess.is_null() {
                return Err(io::Error::other("missing process handle"));
            }
            Ok(Elevated(OwnedHandle::from_raw_handle(info.hProcess)))
        }
    }

    pub(crate) fn cleanup(bits: u8) -> io::Result<()> {
        helper("--system-cleanup", bits.to_string())
    }

    pub(crate) fn helper(mode: &'static str, token: String) -> io::Result<()> {
        if !matches!(
            mode,
            "--system-cleanup" | "--startup-on" | "--startup-off" | "--app-remnant"
        ) || token.is_empty()
            || token.len() > 64
            || !token.bytes().all(|c| c.is_ascii_hexdigit())
        {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        std::thread::spawn(move || {
            let dir = system_dir()?;
            let mut child = elevate(&dir, &std::env::current_exe()?, &[mode.into(), token])?;
            loop {
                match child.poll()? {
                    Some(0) => return Ok(()),
                    Some(code) => return Err(io::Error::from_raw_os_error(code as i32)),
                    None => std::thread::sleep(std::time::Duration::from_millis(250)),
                }
            }
        })
        .join()
        .map_err(|_| io::Error::other("UAC"))?
    }

    pub(super) fn launch(
        dir: &Path,
        step: Step,
        cancel: &AtomicBool,
        deadline: Instant,
    ) -> io::Result<End> {
        // Un thread STA dédié isole l'appel synchrone à ShellExecuteExW.
        // On ne peut pas fermer le bureau sécurisé UAC depuis l'application.
        // Après expiration, le thread garde le verrou et arrête tout lancement tardif.
        use std::sync::{atomic::Ordering, mpsc, Arc};
        use std::time::Duration;
        let dir = dir.to_owned();
        let stop = Arc::new(AtomicBool::new(cancel.load(Ordering::Acquire)));
        let flag = stop.clone();
        let (tx, rx) = mpsc::channel();
        std::thread::Builder::new().spawn(move || {
            let result = run_step(&dir, step, &flag, deadline);
            let _ = tx.send(result);
        })?;
        loop {
            if cancel.load(Ordering::Acquire) {
                stop.store(true, Ordering::Release);
            }
            match rx.recv_timeout(Duration::from_millis(50)) {
                Ok(Ok(End::Exit(0))) if cancel.load(Ordering::Acquire) => {
                    return Ok(End::Cancelled)
                }
                Ok(result) => return result,
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    return Err(io::Error::other("maintenance worker stopped"))
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if Instant::now() >= deadline {
                        return Ok(End::Timeout);
                    }
                }
            }
        }
    }

    fn run_step(dir: &Path, step: Step, cancel: &AtomicBool, deadline: Instant) -> io::Result<End> {
        // Si Windows refuse PROCESS_TERMINATE, ne pas autoriser de chevauchement.
        static PENDING: Mutex<Option<Elevated>> = Mutex::new(None);
        let mut pending = PENDING.try_lock().map_err(|_| io::ErrorKind::WouldBlock)?;
        if let Some(p) = pending.as_mut() {
            if p.poll()?.is_none() {
                return Err(io::ErrorKind::WouldBlock.into());
            }
            *pending = None;
        }
        if let Some(reason) = interrupted(cancel, deadline) {
            return Ok(reason);
        }
        let file = dir.join(step.exe());
        if !file.is_file() {
            return Err(io::ErrorKind::Unsupported.into());
        }
        let args = step.args(dir.as_os_str().encode_wide().next().unwrap() as u8 as char);
        // SAFETY: IsUserAnAdmin ne prend aucun paramètre.
        if unsafe { IsUserAnAdmin() } != 0 {
            return direct(
                Command::new(file)
                    .current_dir(dir)
                    .args(args)
                    .creation_flags(CREATE_NO_WINDOW),
                cancel,
                deadline,
            );
        }
        let mut child = match elevate(dir, &file, &args) {
            Err(e) if e.raw_os_error() == Some(ERROR_CANCELLED as i32) => return Ok(End::Refused),
            result => result?,
        };
        let result = wait(&mut child, cancel, deadline);
        if result.is_err() {
            *pending = Some(child);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::{engine::*, *};
    use std::sync::atomic::Ordering;

    #[test]
    fn closed_catalog_and_arguments() {
        let tasks = catalog(|exe| exe != "sfc.exe");
        assert_eq!(tasks.len(), 4);
        for task in tasks {
            assert_eq!(task.available, task.id != "repair");
            assert!(task.elevated && task.minutes > 0);
        }
        assert_eq!(Step::Dns.args('D'), ["/flushdns"]);
        assert_eq!(Step::Optimize.args('D'), ["D:", "/O"]);
        assert_eq!(
            Step::Cleanup.args('D'),
            [
                "/Online",
                "/Cleanup-Image",
                "/StartComponentCleanup",
                "/NoRestart"
            ]
        );
        assert_eq!(
            Step::Restore.args('D'),
            ["/Online", "/Cleanup-Image", "/RestoreHealth", "/NoRestart"]
        );
        assert_eq!(Step::Verify.args('D'), ["/scannow"]);
        for id in ["", "dns /?", "../Dism.exe", "DNS"] {
            assert_eq!(
                execute(id, &AtomicBool::new(false), |_| panic!(), |_, _| panic!())
                    .unwrap_err()
                    .kind(),
                io::ErrorKind::InvalidInput
            );
        }
    }

    #[test]
    fn only_zero_and_no_false_repair_verdict() {
        let cancel = AtomicBool::new(false);
        for (end, detail) in [
            (End::Refused, "refused"),
            (End::Timeout, "timeout"),
            (End::Cancelled, "cancelled"),
            (End::Exit(3010), "reboot_required"),
            (End::Exit(1), "failed"),
            (End::Exit(u32::MAX), "failed"),
        ] {
            let mut end = Some(end);
            let result = execute(
                "repair",
                &cancel,
                |_| {},
                |s, _| {
                    assert_eq!(s, Step::Restore);
                    Ok(end.take().unwrap())
                },
            )
            .unwrap();
            assert!(!result.ok);
            assert_eq!(result.detail, detail);
        }
        let mut steps = Vec::new();
        let mut events = Vec::new();
        let outcome = execute(
            "repair",
            &cancel,
            |p| events.push((p.step, p.steps)),
            |step, _| {
                steps.push(step);
                Ok(End::Exit(0))
            },
        )
        .unwrap();
        assert_eq!(steps, [Step::Restore, Step::Verify]);
        assert_eq!(events, [(1, 2), (2, 2)]);
        assert!(!outcome.ok);
        assert_eq!(outcome.detail, "unverified");
        assert!(
            execute("dns", &cancel, |_| {}, |_, _| Ok(End::Exit(0)))
                .unwrap()
                .ok
        );
    }

    #[test]
    fn second_elevation_can_be_refused() {
        let result = execute(
            "repair",
            &AtomicBool::new(false),
            |_| {},
            |s, _| {
                Ok(if s == Step::Restore {
                    End::Exit(0)
                } else {
                    End::Refused
                })
            },
        )
        .unwrap();
        assert_eq!(
            (result.ok, result.code, result.detail),
            (false, None, "refused")
        );
    }

    #[test]
    fn cancellation_prevents_next_launch() {
        let cancel = AtomicBool::new(false);
        let outcome = execute(
            "repair",
            &cancel,
            |_| {},
            |s, _| {
                assert_eq!(s, Step::Restore);
                cancel.store(true, Ordering::Release);
                Ok(End::Exit(0))
            },
        )
        .unwrap();
        assert_eq!(outcome.detail, "cancelled");
        assert!(
            !execute("dns", &cancel, |_| panic!(), |_, _| panic!())
                .unwrap()
                .ok
        );
    }

    #[cfg(not(windows))]
    #[test]
    fn unsupported() {
        assert_eq!(list().unwrap_err().kind(), io::ErrorKind::Unsupported);
        assert_eq!(
            run("dns", &AtomicBool::new(false), |_| panic!())
                .unwrap_err()
                .kind(),
            io::ErrorKind::Unsupported
        );
    }

    #[cfg(unix)]
    #[test]
    fn fake_processes() {
        use std::{
            process::Command,
            thread,
            time::{Duration, Instant},
        };
        let dir = tempfile::tempdir().unwrap();
        let fake = |script: &str, cancel: &AtomicBool, ms| {
            let mut cmd = Command::new("/bin/sh");
            cmd.current_dir(dir.path()).args(["-c", script]);
            direct(&mut cmd, cancel, Instant::now() + Duration::from_millis(ms)).unwrap()
        };
        let cancel = AtomicBool::new(false);
        assert_eq!(fake("i=0; while [ $i -lt 20000 ]; do echo abcdefgh; echo 12345678 >&2; i=$((i+1)); done; exit 17", &cancel, 10000), End::Exit(17));
        assert_eq!(fake("exec /bin/sleep 30", &cancel, 100), End::Timeout);
        thread::scope(|scope| {
            scope.spawn(|| {
                thread::sleep(Duration::from_millis(100));
                cancel.store(true, Ordering::Release);
            });
            assert_eq!(fake("exec /bin/sleep 30", &cancel, 5000), End::Cancelled);
        });
    }
}
