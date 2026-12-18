# NeoMeter 1.2.0

輕量的 macOS 選單列效能監視器。每 5 秒更新 CPU、RAM 和記憶體壓力，保留最近 5 分鐘的取樣摘要。

## 編譯與安裝

在已安裝 Apple Command Line Tools 的 Mac 上，從 Eijiro 根目錄執行下列指令。已測試環境為 Apple Silicon、macOS 27.0.1、Swift 6.4 和 macOS SDK 27.0。

```sh
cd macOSApp/neoMeter/NeoMeterApp
./build.sh
open build/NeoMeter.app
```

若已有 NeoMeter 在執行，先從選單結束舊版再開啟新版。要長期使用，可用 Finder 將 build 內的 NeoMeter.app 複製到個人「應用程式」資料夾（~/Applications）。編譯腳本只做本機簽章，不會自動安裝或設定登入啟動。

## 登入時自動啟動

請先從固定安裝位置（例如 ~/Applications）開啟 NeoMeter，再點選「登入時自動啟動」。打勾代表 macOS 已啟用，再點一次即可取消。若顯示「需系統核准」，點選該項以前往系統設定允許 NeoMeter，或選「取消登入項目註冊」。變更於下次登入生效，取消不會結束目前的 App。

## 系統維護

在「系統維護 → ControlCenter」查看最近取樣的 CPU、記憶體和執行時間。選擇「重新啟動 ControlCenter…」並確認後，選單列圖示可能短暫消失。偵測到新程序後會顯示提示。

高記憶體提醒預設開啟，可獨立取消勾選。300 MB 是提醒參考值，持續 1 分鐘才提示，同一程序每小時最多一次。提醒不會自動重啟。

## 使用方式

- 綠、黃、紅分別表示正常、警告、嚴重記憶體壓力。白色表示無法取得壓力等級。
- 卡頓後開啟「最近 5 分鐘」，選取時間查看當時 CPU 和記憶體用量最高的程序。排行榜會在重新展開主選單時更新。
- 「退出使用中的 App」會要求一般 App 正常退出。請先儲存工作。
- 「持續高負載提醒」可取消勾選。結束 NeoMeter 會清除取樣紀錄。

詳見[設計規格](spec.md)與[版本紀錄](CHANGELOG.md)。
