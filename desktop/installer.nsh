!macro customHeader
  !ifndef MUI_HEADERIMAGE_RIGHT
    !define MUI_HEADERIMAGE_RIGHT
  !endif
  !ifndef MUI_BGCOLOR
    !define MUI_BGCOLOR "0B1120"
  !endif
  !ifndef MUI_TEXTCOLOR
    !define MUI_TEXTCOLOR "F8FAFC"
  !endif
  ShowInstDetails show
  InstallColors "38BDF8" "060D17"
  BrandingText "ELISA-VOICE 2.0 Windows Desktop"
!macroend

!macro customInstall
  SetDetailsView show
  SetCtlColors $HWNDPARENT "F8FAFC" "0B1120"

  GetDlgItem $1 $HWNDPARENT 1034
  IntCmp $1 0 elisa_in_skip_1034
    SetCtlColors $1 "F8FAFC" "0B1120"
  elisa_in_skip_1034:

  GetDlgItem $1 $HWNDPARENT 1035
  IntCmp $1 0 elisa_in_skip_1035
    SetCtlColors $1 "7DD3FC" "0B1120"
  elisa_in_skip_1035:

  GetDlgItem $1 $HWNDPARENT 1037
  IntCmp $1 0 elisa_in_skip_1037
    SetCtlColors $1 "F8FAFC" "0B1120"
  elisa_in_skip_1037:

  GetDlgItem $1 $HWNDPARENT 1038
  IntCmp $1 0 elisa_in_skip_1038
    SetCtlColors $1 "7DD3FC" "0B1120"
  elisa_in_skip_1038:

  GetDlgItem $1 $HWNDPARENT 1046
  IntCmp $1 0 elisa_in_skip_1046
    SetCtlColors $1 "F8FAFC" "0B1120"
  elisa_in_skip_1046:

  GetDlgItem $1 $HWNDPARENT 1039
  IntCmp $1 0 elisa_in_skip_1039
    SetCtlColors $1 "F8FAFC" "0B1120"
  elisa_in_skip_1039:

  GetDlgItem $1 $HWNDPARENT 1028
  IntCmp $1 0 elisa_in_skip_1028
    SetCtlColors $1 "7DD3FC" "0B1120"
  elisa_in_skip_1028:

  GetDlgItem $1 $HWNDPARENT 1256
  IntCmp $1 0 elisa_in_skip_1256
    SetCtlColors $1 "7DD3FC" "0B1120"
  elisa_in_skip_1256:

  FindWindow $0 "#32770" "" $HWNDPARENT
  IntCmp $0 0 elisa_in_done
  SetCtlColors $0 "F8FAFC" "0B1120"

  GetDlgItem $1 $0 1006
  IntCmp $1 0 elisa_in_skip_1006
    SetCtlColors $1 "E0F2FE" "0B1120"
  elisa_in_skip_1006:

  GetDlgItem $1 $0 1016
  IntCmp $1 0 elisa_in_done
    SendMessage $1 0x1001 0 0x170D06
    SendMessage $1 0x1026 0 0x170D06
    SendMessage $1 0x1024 0 0xF8BD38
  elisa_in_done:

  DetailPrint "[01/10] INIT // Bootstrapping ELISA-VOICE 2.0 x64 AI runtime..."
  Sleep 35
  DetailPrint "[02/10] CORE // Mounting Vite 2.0 UI + Node server bundle..."
  Sleep 35
  DetailPrint "[03/10] VAULT // Enabling Windows DPAPI encrypted credential store..."
  Sleep 35
  DetailPrint "[04/10] AI   // Linking Gemini, OpenAI, Claude & Local Ollama..."
  Sleep 35
  DetailPrint "[05/10] NET  // Binding isolated loopback bridge 127.0.0.1:PORT..."
  Sleep 35
  DetailPrint "[06/10] DOCS // Preparing local PDF, Word & Excel intelligence..."
  Sleep 35
  DetailPrint "[07/10] SEC  // Configuring sandboxed Electron preload & scrypt lock..."
  Sleep 35
  DetailPrint "[08/10] DESK // Registering ELISA-VOICE Desktop & Start Menu shortcuts..."
  Sleep 35
  DetailPrint "[09/10] UI   // Preloading Hindi/English Voice Avatar & Studio..."
  Sleep 35
  DetailPrint "[10/10] DONE // ELISA-VOICE 2.0 ready. Launching desktop workspace..."
!macroend

!macro customUnInstall
  SetDetailsView show
  SetCtlColors $HWNDPARENT "F8FAFC" "0B1120"

  FindWindow $0 "#32770" "" $HWNDPARENT
  IntCmp $0 0 elisa_un_done
  SetCtlColors $0 "F8FAFC" "0B1120"

  GetDlgItem $1 $0 1016
  IntCmp $1 0 elisa_un_done
    SendMessage $1 0x1001 0 0x170D06
    SendMessage $1 0x1026 0 0x170D06
    SendMessage $1 0x1024 0 0xF8BD38
  elisa_un_done:

  DetailPrint "[ELISA-VOICE] // Cleaning up standalone desktop installation..."
!macroend
