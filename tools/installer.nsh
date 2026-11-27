!include MUI2.nsh
!include nsDialogs.nsh
!ifndef BUILD_UNINSTALLER
Var AmadeusDesktopChoice
Var AmadeusMenuChoice
Var AmadeusDesktopControl
Var AmadeusMenuControl
!macro customInit
 StrCpy $AmadeusDesktopChoice 1
 StrCpy $AmadeusMenuChoice 1
!macroend
!macro customPageAfterChangeDir
 Page custom AmadeusShortcutsPage AmadeusShortcutsLeave
!macroend
Function AmadeusShortcutsPage
 !insertmacro MUI_HEADER_TEXT "Accesos directos" "Elige cómo quieres abrir Amadeus."
 nsDialogs::Create 1018
 Pop $0
 ${If} $0 == error
  Abort
 ${EndIf}
 ${NSD_CreateLabel} 0 0 100% 30u "Puedes crear ambos accesos, uno de ellos o ninguno."
 Pop $0
 ${NSD_CreateCheckbox} 0 40u 100% 18u "Crear acceso directo en el escritorio"
 Pop $AmadeusDesktopControl
 ${NSD_SetState} $AmadeusDesktopControl $AmadeusDesktopChoice
 ${NSD_CreateCheckbox} 0 67u 100% 18u "Crear acceso en el menú Inicio"
 Pop $AmadeusMenuControl
 ${NSD_SetState} $AmadeusMenuControl $AmadeusMenuChoice
 nsDialogs::Show
FunctionEnd
Function AmadeusShortcutsLeave
 ${NSD_GetState} $AmadeusDesktopControl $AmadeusDesktopChoice
 ${NSD_GetState} $AmadeusMenuControl $AmadeusMenuChoice
FunctionEnd
!macro customInstall
 ${If} $AmadeusDesktopChoice == 1
  CreateShortCut "$newDesktopLink" "$appExe" "" "$INSTDIR\resources\app.asar.unpacked\tools\amadeus-v6.ico" 0
  WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "AmadeusDesktopShortcut" 1
 ${Else}
  WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "AmadeusDesktopShortcut" 0
 ${EndIf}
 ${If} $AmadeusMenuChoice == 1
  CreateShortCut "$newStartMenuLink" "$appExe" "" "$INSTDIR\resources\app.asar.unpacked\tools\amadeus-v6.ico" 0
  WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "AmadeusMenuShortcut" 1
 ${Else}
  WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "AmadeusMenuShortcut" 0
 ${EndIf}
!macroend
!else
!macro customUnInstall
 ReadRegDWORD $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "AmadeusDesktopShortcut"
 ${If} $R0 == 1
  Delete "$newDesktopLink"
 ${EndIf}
 ReadRegDWORD $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "AmadeusMenuShortcut"
 ${If} $R0 == 1
  Delete "$newStartMenuLink"
 ${EndIf}
!macroend
!endif
