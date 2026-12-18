use super::{rules::*, Panel, PlatformError, Setting};
use windows::{
    core::{BOOL, BSTR, HSTRING, PCWSTR},
    Win32::{
        Foundation::{CloseHandle, HANDLE},
        NetworkManagement::WindowsFirewall::*,
        Security::*,
        System::{
            Com::*,
            Ole::*,
            Rpc::{RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE},
            SystemInformation::{GetSystemDirectoryW, GetSystemWindowsDirectoryW},
            Threading::{GetCurrentProcess, OpenProcessToken},
            Variant::*,
            Wmi::*,
        },
    },
};
use winreg::{enums::*, RegKey};

pub(super) fn open(panel: Panel) -> Result<(), PlatformError> {
    match panel {
        Panel::Uri(uri) => crate::panels::spawn_explorer(|cmd| {
            cmd.arg(uri);
        }),
        Panel::System(exe, args) => {
            let mut buf = [0; 260];
            let len = unsafe { GetSystemDirectoryW(Some(&mut buf)) } as usize;
            if len == 0 || len >= buf.len() {
                return Err(PlatformError::Failed("system_directory".into()));
            }
            use std::os::windows::ffi::OsStringExt;
            let dir = std::path::PathBuf::from(std::ffi::OsString::from_wide(&buf[..len]));
            std::process::Command::new(dir.join(exe))
                .args(args)
                .spawn()
                .map(|_| ())
                .map_err(|e| PlatformError::Failed(e.to_string()))
        }
    }
}

fn read(user: bool, key: &str, name: &str) -> Value {
    let root = RegKey::predef(if user {
        HKEY_CURRENT_USER
    } else {
        HKEY_LOCAL_MACHINE
    });
    let raw = root
        .open_subkey_with_flags(key, KEY_QUERY_VALUE | KEY_WOW64_64KEY)
        .and_then(|k| k.get_raw_value(name));
    match raw {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Value::Missing,
        Ok(v) if v.vtype == REG_DWORD && v.bytes.len() == 4 => {
            Value::Dword(u32::from_le_bytes(v.bytes.as_ref().try_into().unwrap()))
        }
        Ok(v) if v.vtype == REG_SZ && v.bytes.len().is_multiple_of(2) => {
            let mut units: Vec<_> = v
                .bytes
                .as_chunks::<2>()
                .0
                .iter()
                .map(|p| u16::from_le_bytes([p[0], p[1]]))
                .collect();
            if units.last() == Some(&0) {
                units.pop();
            }
            String::from_utf16(&units).map_or(Value::Error, Value::Text)
        }
        _ => Value::Error,
    }
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() }
    }
}

const CIM: &str = r"ROOT\CIMV2";

// Requêtes locales uniquement. Exiger une instance unique et une fin d'énumération
// explicite (WBEM_S_FALSE) : délai dépassé, propriété nulle ou doublon = inconnu.
fn query(
    locator: Option<&IWbemLocator>,
    namespace: &str,
    sql: &str,
    field: &str,
) -> Option<VARIANT> {
    unsafe {
        let empty = BSTR::new();
        let svc = locator?
            .ConnectServer(
                &namespace.into(),
                &empty,
                &empty,
                &empty,
                WBEM_FLAG_CONNECT_USE_MAX_WAIT.0,
                &empty,
                None,
            )
            .ok()?;
        CoSetProxyBlanket(
            &svc,
            RPC_C_AUTHN_WINNT,
            RPC_C_AUTHZ_NONE,
            PCWSTR::null(),
            RPC_C_AUTHN_LEVEL_PKT_PRIVACY,
            RPC_C_IMP_LEVEL_IMPERSONATE,
            None,
            EOAC_NONE,
        )
        .ok()?;
        let rows = svc
            .ExecQuery(
                &"WQL".into(),
                &sql.into(),
                WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                None,
            )
            .ok()?;
        let mut objects = [None, None];
        let mut count = 0;
        if rows.Next(4000, &mut objects, &mut count).0 != WBEM_S_FALSE.0 || count != 1 {
            return None;
        }
        let mut value = VARIANT::default();
        objects[0]
            .as_ref()?
            .Get(&HSTRING::from(field), 0, &mut value, None, None)
            .ok()?;
        Some(value)
    }
}

fn number(value: VARIANT) -> Option<u32> {
    match value.vt() {
        VT_I4 | VT_UI4 | VT_I2 | VT_UI2 | VT_UI1 => u32::try_from(&value).ok(),
        _ => None,
    }
}

fn disk(locator: Option<&IWbemLocator>) -> Verdict {
    let mut path = [0; 260];
    let len = unsafe { GetSystemWindowsDirectoryW(Some(&mut path)) } as usize;
    let drive = char::from_u32(path[0].into())?;
    if !(3..path.len()).contains(&len) || !drive.is_ascii_alphabetic() || path[1] != 58 {
        return None;
    }
    protection(
        query(
            locator,
            r"ROOT\CIMV2\Security\MicrosoftVolumeEncryption",
            &format!(
                "SELECT ProtectionStatus FROM Win32_EncryptableVolume WHERE DriveLetter='{drive}:'"
            ),
            "ProtectionStatus",
        )
        .and_then(number),
    )
}

fn services(value: VARIANT) -> Option<Vec<i32>> {
    if value.vt() != VT_ARRAY | VT_I4 {
        return None;
    }
    // VARIANT possède le SAFEARRAY pendant toute la lecture. SAFEARRAY de CIM_UINT32
    // représenté par des LONG en Automation, sans VT_BYREF.
    unsafe {
        let array = value.Anonymous.Anonymous.Anonymous.parray;
        if array.is_null() || SafeArrayGetDim(array) != 1 || SafeArrayGetElemsize(array) != 4 {
            return None;
        }
        let first = SafeArrayGetLBound(array, 1).ok()?;
        let last = SafeArrayGetUBound(array, 1).ok()?;
        (first..=last)
            .map(|index| {
                let mut item = 0i32;
                SafeArrayGetElement(array, &index, (&raw mut item).cast()).ok()?;
                Some(item)
            })
            .collect()
    }
}

fn profiles() -> Verdict {
    unsafe {
        let policy: INetFwPolicy2 =
            CoCreateInstance(&NetFwPolicy2, None, CLSCTX_INPROC_SERVER).ok()?;
        firewall(policy.CurrentProfileTypes().ok(), |bit| {
            policy
                .get_FirewallEnabled(NET_FW_PROFILE_TYPE2(bit))
                .ok()
                .map(|b| b.as_bool())
        })
    }
}

fn elevation() -> Option<i32> {
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).ok()?;
        let mut kind = TOKEN_ELEVATION_TYPE::default();
        let mut len = 0;
        let result = GetTokenInformation(
            token,
            TokenElevationType,
            Some((&raw mut kind).cast()),
            size_of_val(&kind) as u32,
            &mut len,
        );
        let _ = CloseHandle(token);
        result.ok()?;
        Some(kind.0)
    }
}

fn admin() -> Verdict {
    unsafe {
        let mut buffer = [0u32; 17];
        let mut len = size_of_val(&buffer) as u32;
        let sid = PSID(buffer.as_mut_ptr().cast());
        CreateWellKnownSid(WinBuiltinAdministratorsSid, None, Some(sid), &mut len).ok()?;
        let mut member = BOOL::default();
        CheckTokenMembership(None, sid, &mut member).ok()?;
        Some(member.as_bool())
    }
}

pub(super) fn check() -> Vec<Setting> {
    let mut result = registry(read);
    let apartment = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }
        .ok()
        .ok()
        .map(|_| Apartment);
    let locator: Option<IWbemLocator> = apartment
        .as_ref()
        .and_then(|_| unsafe { CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER).ok() });
    let wmi = locator.as_ref();
    let feature = |name: &str| {
        query(
            wmi,
            CIM,
            &format!("SELECT InstallState FROM Win32_OptionalFeature WHERE Name='{name}'"),
            "InstallState",
        )
        .and_then(number)
    };
    let guest = query(
        wmi,
        CIM,
        "SELECT Disabled FROM Win32_UserAccount WHERE LocalAccount=TRUE AND SID LIKE '%-501'",
        "Disabled",
    )
    .filter(|v| v.vt() == VT_BOOL)
    .and_then(|v| bool::try_from(&v).ok());
    let pref = query(
        wmi,
        r"ROOT\Microsoft\Windows\Defender",
        "SELECT PUAProtection FROM MSFT_MpPreference",
        "PUAProtection",
    )
    .and_then(number);
    let realtime = query(
        wmi,
        r"ROOT\Microsoft\Windows\Defender",
        "SELECT RealTimeProtectionEnabled FROM MSFT_MpComputerStatus",
        "RealTimeProtectionEnabled",
    )
    .filter(|v| v.vt() == VT_BOOL)
    .and_then(|v| bool::try_from(&v).ok());
    let running = query(
        wmi,
        r"ROOT\Microsoft\Windows\DeviceGuard",
        "SELECT SecurityServicesRunning FROM Win32_DeviceGuard",
        "SecurityServicesRunning",
    )
    .and_then(services);
    result.extend([
        setting("disk_encryption", Some("encryption"), disk(wmi)),
        setting("pua", Some("reputation"), pua(pref, realtime)),
        setting(
            "firewall",
            Some("firewall"),
            apartment.as_ref().and_then(|_| profiles()),
        ),
        setting(
            "smb1",
            Some("features"),
            smb(
                feature("SMB1Protocol-Client"),
                feature("SMB1Protocol-Server"),
            ),
        ),
        setting("guest", None, guest),
        setting(
            "memory_integrity",
            Some("device_security"),
            memory(running.as_deref()),
        ),
        setting(
            "standard_account",
            Some("accounts"),
            standard(elevation(), admin),
        ),
    ]);
    result
}
