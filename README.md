# USUIHONviewer

Three.js を使用した、紙の本のようにページが湾曲してめくれる3D漫画ビューアです。
HTML / CSS / JavaScript の静的ファイルのみで構成されており、レンタルサーバーや GitHub Pages にアップロードするだけで動作します。

## デモ
- [デモを開く](https://matsuzakiin.github.io/USUIHONviewer/)

## 主な機能
- ページの湾曲・影・表紙/裏表紙の開閉を再現した3Dページめくり
- PC（マウスドラッグ / クリック / ホイールズーム / キーボード操作）対応
- スマートフォン・タブレット（スワイプ / ピンチズーム / 縦画面1ページ・横画面見開き自動切替）対応
- `books.json` による複数作品の管理・URLパラメータ（`?book=作品ID`）での切り替え

## フォルダ構成
```text
├── index.html
├── style.css
├── main.js
├── books.json
└── books/
    └── sample-01/
        ├── 00.jpg
        ├── 01.jpg
        ├── 02.jpg
        ├── 03.jpg
        ├── 04.jpg
        ├── 05.jpg
        ├── 06.jpg
        └── 07.jpg
```

## 使い方
1. `books/` フォルダ内に作品ごとのフォルダを作成し、連番画像（例：`00.jpg`, `01.jpg`...）を配置します。
2. `books.json` に作品情報を登録します。
3. 複数作品を登録した場合は、`index.html?book=作品ID` の形式でリンクすると指定した作品が開きます。

### `books.json` の設定項目
| 項目 | 説明 | 例 |
| :--- | :--- | :--- |
| `default_book` | `?book=` 指定がないときに開く作品ID | `"sample-01"` |
| `viewer_name` | ブラウザのタブタイトル末尾に表示するビューア名（空欄なら非表示） | `"USUIHONviewer"` |
| `back_url` | 左上に表示する戻り先URL（空欄なら非表示） | `"https://example.com/"` |
| `back_label` | 戻るボタンの表示テキスト | `"← 一覧に戻る"` |
| `title` | 作品タイトル（ブラウザのタブ名に反映） | `"サンプル作品"` |
| `page_dir` | ページ画像のフォルダパス | `"books/sample-01/"` |
| `page_count` | 総ページ数（表紙・裏表紙を含む） | `8` |
| `page_ext` | 画像の拡張子（`jpg` / `png` / `webp`） | `"jpg"` |
| `start_num` | 連番の開始番号（省略時 `0`） | `0` または `1` |
| `digits` | 連番の桁数（省略時 `2`） | `2`（00） / `3`（001） |
| `back_cover` | 最終ページを裏表紙として単ページ表示するか（`true` / `false`） | `true` |
| `size` | 本の判型（`bunko` / `shinsho` / `b6` / `a5` / `b5`） | `"a5"` |
| `width` | 本の幅（任意・`height` と同時指定で `size` より優先、正方形等に対応） | `150` |
| `height` | 本の高さ（任意・`width` と同時指定で `size` より優先） | `150` |

## 操作方法
* **ページめくり**：画面左右クリック / ドラッグ・スワイプ / `←` `→` キー / `Space` キー
* **拡大・縮小**：マウスホイール / ピンチ操作 / `Enter` キー（またはダブルタップ）で拡大・リセット
* **拡大中の移動**：ドラッグ / 矢印キー
* **全画面切替**：`F` キー

## License / ライセンス

[MIT License](LICENSE)（`books/` 内のデモ用サンプル画像は対象外です）

[MIT License](LICENSE) (Sample images in `books/` are excluded.)
