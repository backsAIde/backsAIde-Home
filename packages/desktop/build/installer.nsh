; Before the files are replaced, the running program is asked to save and to end. Only if it does not within twelve
; seconds, the installer goes on and ends it by force, as it always did.
; The planned backup and the start with Windows go with the program. An update removes the old one first and has to leave it in place.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::Exec '"$SYSDIR\schtasks.exe" /delete /tn "backsAIde Home Sicherung" /f'
    Pop $R0
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "backsAIde Home"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "backsAIde Home"
  ${endIf}
!macroend

!macro customInit
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --beenden'
    StrCpy $R1 0
    ${do}
      Sleep 500
      IntOp $R1 $R1 + 1
      ; Windows does not let anybody write to a program that is running.
      ClearErrors
      FileOpen $R2 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
      ${ifNot} ${Errors}
        FileClose $R2
        ${exitDo}
      ${endIf}
    ${loopUntil} $R1 >= 24
  ${endIf}
!macroend
