!macro NSIS_HOOK_PREINSTALL
  nsExec::ExecToLog 'taskkill /F /IM WearSuite.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM scrcpy.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM adb.exe /T'
  Sleep 400
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::ExecToLog 'taskkill /F /IM WearSuite.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM scrcpy.exe /T'
  nsExec::ExecToLog 'taskkill /F /IM adb.exe /T'
  Sleep 400
!macroend
