# WhatsApp (MayTAPI) -> Smart AI Invoice Extractor -> Google Sheet & Drive

Automatically extracts incoming WhatsApp messages and invoice attachments (**Images, PDFs, Excel `.xlsx`, CSV**) sent from **`9882830548`** to MayTAPI Phone ID **`34244`**, saves attachments to Google Drive, runs **Gemini 2.5 Pro** (with **Gemini 2.5 Flash** fallback) to extract structured invoice fields (including rubber stamps and handwritten Hindi/English bills), and logs all 11 columns into the **`Extractor`** tab of your Google Sheet.

## Google Sheet Columns (`Extractor` Tab)
| Col | Header | Source |
|---|---|---|
| A | `Timestamp` | IST timestamp (`dd/MM/yyyy HH:mm:ss`) |
| B | `Unique ID` | Auto-incrementing (`RKD_2026_B_A_1`, `RKD_2026_B_A_2`, ...) |
| C | `Supplier Name` | AI extracted (checks header, rubber stamp, & bank details) |
| D | `Invoice Number` | AI extracted |
| E | `Invoice Date` | AI extracted (`DD-MM-YYYY`) |
| F | `Vehicle Registration Number` | AI extracted (uppercase, no spaces) |
| G | `Quantity in Kg` | AI extracted (auto-converts Quintal/MT to Kg) |
| H | `Purchase Rate per Kg` | AI extracted (auto-converts per-Quintal/MT rate to per-Kg) |
| I | `Total Invoice Amount` | AI extracted |
| J | `Message` | WhatsApp text / caption |
| K | `Attachment Link` | Google Drive file URL |

## Updating Apps Script After Pulling Changes
1. Open your Google Sheet → **Extensions → Apps Script**.
2. Replace `Code.gs` with the latest [`Code.gs`](./Code.gs) and **Save** (`Ctrl + S`).
3. **Important**: Click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy** so your live Web App URL uses the updated code!
4. Ensure `CONFIG.GEMINI_API_KEY` has active credits/quota in Google AI Studio (`https://aistudio.google.com/apikey` or `https://ai.studio/projects`).
