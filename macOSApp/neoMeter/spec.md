# NeoMeter 設計規格

## 架構

Swift AppKit 使用 NSStatusItem 和 NSMenu，透過 LSUIElement 隱藏 Dock 圖示。Meter.h 定義 Swift 與 C 共用的資料結構。Meter.c 透過 Mach、sysctl 和 libproc 取樣，Meter.swift 負責計算差值、顯示選單與提醒。無第三方套件，無網路傳輸。

## 取樣與判讀

- 每 5 秒取樣，允許 0.5 秒排程彈性。首次取樣及間隔達 20 秒後重新建立 CPU 基準。
- 整體 CPU 以忙碌時脈占比計算。程序 CPU 以單核心為 100%，可超過 100%。依 PID 與啟動時間配對，避免 PID 重用造成誤判。
- RAM 為系統頁面統計估值，色點取自系統記憶體壓力。程序記憶體採實體占用量，只列出目前權限可讀取的程序，同一 App 的輔助程序分開列出。
- 記憶體警告、嚴重壓力或換出速率超過 5 MiB/s 時，優先提示記憶體最高的程序。其餘情況下整體 CPU 達 80% 時提示 CPU 排行。這些提示只供排查。
- 連續 3 次有效取樣出現記憶體吃緊或 CPU 達 90% 時，顯示 6 秒提醒，兩次提醒至少相隔 5 分鐘。

## 登入項目

使用 macOS 13 起提供的 SMAppService.mainApp。只在使用者操作時註冊或取消，每次展開選單向系統讀取狀態，不另存布林值或增加背景程序。需要核准時提供系統設定入口與取消註冊選項。

## 資料與操作

最近 300 秒的整體用量、換出速率及各項最高用量程序摘要僅存於記憶體。提醒偏好存於 UserDefaults。退出功能使用 NSRunningApplication.terminate()，排除 Finder 及非一般視窗 App。編譯產物和模組快取都放在 build/。
