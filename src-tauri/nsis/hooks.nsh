; Jusqu'à la version 0.2.72, l'application s'installait sous un autre nom : OLD_NAME (dossier, raccourcis et
; entrée de désinstallation). C'est le seul endroit, avec `src/app/oldNames.ts`, où cet ancien nom doit rester :
; sans lui, une mise à jour laisserait deux applications côte à côte et un raccourci vers l'ancienne.
; L'ancienne est retirée par son propre désinstalleur, seulement si c'est bien la nôtre (cleanpeak.exe). Les
; données (quarantaine, réglages) sont ailleurs et ne sont pas touchées.
!define OLD_NAME "CleanMyMac"

!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${OLD_NAME}" "MainBinaryName"
  StrCpy $R1 "$LOCALAPPDATA\${OLD_NAME}"
  ${If} $R0 == "${MAINBINARYNAME}.exe"
  ${AndIf} $R1 != $INSTDIR
  ${AndIf} ${FileExists} "$R1\${MAINBINARYNAME}.exe"
  ${AndIf} ${FileExists} "$R1\uninstall.exe"
    StrCpy $R2 0
    ${If} ${FileExists} "$DESKTOP\${OLD_NAME}.lnk"
      StrCpy $R2 1
    ${EndIf}
    ; `_?=` : attendre la vraie fin (sinon le désinstalleur se recopie ailleurs et rend la main aussitôt).
    ExecWait '"$R1\uninstall.exe" /S _?=$R1' $R3
    ${If} $R3 == 0
      Delete "$R1\uninstall.exe"
      RMDir "$R1"
    ${EndIf}
    ; Une mise à jour ne crée pas de raccourci d'elle-même : on remplace ceux de l'ancien nom.
    StrCpy $R4 $UpdateMode
    StrCpy $UpdateMode 0
    Call CreateOrUpdateStartMenuShortcut
    ${If} $R2 = 1
      Call CreateOrUpdateDesktopShortcut
    ${EndIf}
    StrCpy $UpdateMode $R4
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode != 1
    DeleteRegKey HKCU "Software\Classes\Directory\shell\CleanPeak.Scan"
    DeleteRegKey HKCU "Software\Classes\Directory\shell\CleanPeak.Uninstall"
  ${EndIf}
!macroend
