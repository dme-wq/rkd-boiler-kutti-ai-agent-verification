/**
 * WhatsApp (MayTAPI) -> Smart AI Invoice Extractor -> Google Sheet & Drive
 *
 * Receives incoming WhatsApp messages via MayTAPI webhook (doPost),
 * filters only messages from the allowed Indian number (9882830548),
 * saves any attachment (Image, PDF, Excel, CSV) to Google Drive,
 * extracts structured invoice data using Gemini AI (including rubber stamps & handwritten bills),
 * and appends the 11-column row to the "Extractor" tab in Google Sheets.
 */

const CONFIG = {
  SPREADSHEET_ID: '1Q1koKprspj-Hvq3FBVbdNOZz-Ob0gwEAKkAbiPcMsoA',
  SHEET_NAME: 'Extractor',
  DRIVE_FOLDER_ID: '1eO7Zqe1esi4yRrzrwTctwkILytatlLK2',
  ALLOWED_PHONE_10_DIGIT: '9882830548',

  // MayTAPI configuration
  MAYTAPI_PRODUCT_ID: '0d0df307-0553-4dfd-8597-e3c2fd5300eb',
  MAYTAPI_TOKEN: '54f10e32-bdf4-49cd-a464-33dc87c7c001',
  MAYTAPI_PHONE_ID: '34244',

  // Gemini AI configuration (set your key here in Apps Script or via Script Properties: GEMINI_API_KEY)
  GEMINI_API_KEY: 'PASTE_YOUR_GEMINI_API_KEY_HERE',
  GEMINI_PRIMARY_MODEL: 'gemini-3.8-flash',
  GEMINI_FALLBACK_MODEL: 'gemini-flash-latest',

  // Deployed Apps Script Web App URL
  WEB_APP_URL: 'https://script.google.com/macros/s/AKfycbzJB_5-pzHMbo_QVwIX2i-X6c-Vp7UgVJeJRK2wcNHtyKn9QL5hfPNVtLXPFTG5854euA/exec',
};

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
  'video/mp4': '.mp4',
  'video/3gpp': '.3gp',
  'audio/ogg': '.ogg',
  'audio/ogg; codecs=opus': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

const INVOICE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    supplierName: { type: 'STRING', nullable: true },
    invoiceNumber: { type: 'STRING', nullable: true },
    invoiceDate: { type: 'STRING', nullable: true },
    vehicleRegistrationNumber: { type: 'STRING', nullable: true },
    quantityInKg: { type: 'NUMBER', nullable: true },
    purchaseRatePerKg: { type: 'NUMBER', nullable: true },
    totalInvoiceAmount: { type: 'NUMBER', nullable: true },
  },
  required: [
    'supplierName',
    'invoiceNumber',
    'invoiceDate',
    'vehicleRegistrationNumber',
    'quantityInKg',
    'purchaseRatePerKg',
    'totalInvoiceAmount',
  ],
};

const EXTRACTION_PROMPT = [
  'You are an expert Indian GST & Mandi/Boiler fuel invoice data extraction AI.',
  'Extract the following fields from the provided invoice (which may be a printed bill, PDF, Excel/CSV table, or handwritten Hindi/English bill photo):',
  '',
  '1. supplierName:',
  '   - Name of the seller/supplier issuing the bill (NOT the buyer "RKD Furnishing Pvt. Ltd.").',
  '   - IMPORTANT: If the supplier name at the top is missing, unclear, or only in Hindi, check the rubber stamp / seal at the bottom or the bank account holder name and use the clean English name if available (e.g., "POONIA KRISHI FARM", "SANVI ENTERPRISES", "VISHNU ENTERPRISES").',
  '',
  '2. invoiceNumber:',
  '   - The Bill / Invoice / Challan / Serial number (e.g., "212", "60", "57").',
  '',
  '3. invoiceDate:',
  '   - Date of the invoice formatted strictly as DD-MM-YYYY (e.g., "03-12-2026", "06-12-2026", "08-12-2026").',
  '',
  '4. vehicleRegistrationNumber:',
  '   - Motor Vehicle / Truck / Tempo / Tractor registration number in uppercase with NO spaces or hyphens (e.g., "HR62A2938", "RJ10GC3299", "HR64B3331").',
  '',
  '5. quantityInKg:',
  '   - Total quantity in Kilograms (Kg) as a plain number (no commas or units).',
  '   - UNIT CONVERSION RULE: If the bill is in Quintals (1 Quintal = 100 Kg; often seen when rate is ~300-900 per quintal and qty * rate = total), multiply quantity by 100 to convert to Kg (e.g., 286 quintals -> 28600).',
  '   - If in Metric Tons / MT / Ton (1 MT = 1000 Kg), multiply by 1000.',
  '   - If already in Kg / KGS, return as-is (e.g., 18240, 35480).',
  '',
  '6. purchaseRatePerKg:',
  '   - Rate per Kg as a plain number.',
  '   - If rate was per Quintal, divide by 100 (e.g., 560 per quintal -> 5.6).',
  '   - If rate was per Ton/MT, divide by 1000.',
  '   - Verify mathematically: quantityInKg * purchaseRatePerKg should approximately equal totalInvoiceAmount (before or with tax).',
  '',
  '7. totalInvoiceAmount:',
  '   - Final Total Invoice Amount (grand total / कुल योग) as a plain number without commas or currency symbols (e.g., 107616, 160160, 186270).',
  '',
  'Return null for any field that is genuinely not present in the document.',
].join('\n');

/**
 * Health check endpoint. Open your deployed Web App URL in a browser to verify it works.
 */
function doGet() {
  return jsonResponse({
    status: 'ok',
    service: 'WhatsApp MayTAPI AI Invoice Extractor',
    sheetId: CONFIG.SPREADSHEET_ID,
    tabName: CONFIG.SHEET_NAME,
    allowedNumber: CONFIG.ALLOWED_PHONE_10_DIGIT,
  });
}

/**
 * Webhook endpoint for MayTAPI incoming events.
 * @param {GoogleAppsScript.Events.DoPost} e
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ status: 'ignored', reason: 'empty_body' });
    }

    const payload = JSON.parse(e.postData.contents);

    if (payload.type !== 'message' || !payload.message) {
      return jsonResponse({ status: 'ignored', reason: 'not_a_message_event' });
    }

    if (payload.phone_id && String(payload.phone_id) !== String(CONFIG.MAYTAPI_PHONE_ID)) {
      return jsonResponse({ status: 'ignored', reason: 'phone_id_mismatch' });
    }

    const msg = payload.message;

    if (msg.fromMe === true) {
      return jsonResponse({ status: 'ignored', reason: 'from_me' });
    }

    const senderRaw = extractSenderRaw(payload);
    if (!isAllowedIndianNumber(senderRaw)) {
      return jsonResponse({ status: 'ignored', reason: 'unauthorized_sender', sender: senderRaw });
    }

    if (msg.id && isDuplicateMessage(msg.id)) {
      return jsonResponse({ status: 'ignored', reason: 'duplicate_message', id: msg.id });
    }

    const messageText = extractMessageText(msg);
    let attachmentLink = '';
    let extracted = emptyExtraction();

    if (msg.url) {
      const saved = saveAttachmentToDrive(msg.url, msg.filename, msg.mime);
      attachmentLink = saved.url;

      try {
        extracted = extractInvoiceWithGemini(saved.blob, saved.mimeType, saved.filename, messageText);
      } catch (aiErr) {
        console.error('Gemini extraction error:', aiErr);
        extracted.supplierName = 'AI Error: ' + aiErr.message;
      }
    }

    if (!messageText && !attachmentLink) {
      return jsonResponse({ status: 'ignored', reason: 'empty_content' });
    }

    const now = new Date();
    const timestamp = Utilities.formatDate(now, 'Asia/Kolkata', 'dd/MM/yyyy HH:mm:ss');

    const rowWithoutId = [
      timestamp,
      '',
      extracted.supplierName || '',
      extracted.invoiceNumber || '',
      extracted.invoiceDate || '',
      extracted.vehicleRegistrationNumber || '',
      extracted.quantityInKg !== null && extracted.quantityInKg !== undefined ? extracted.quantityInKg : '',
      extracted.purchaseRatePerKg !== null && extracted.purchaseRatePerKg !== undefined ? extracted.purchaseRatePerKg : '',
      extracted.totalInvoiceAmount !== null && extracted.totalInvoiceAmount !== undefined ? extracted.totalInvoiceAmount : '',
      messageText,
      attachmentLink,
    ];

    const uniqueId = appendToExtractorSheet(rowWithoutId, now);

    return jsonResponse({
      status: 'success',
      uniqueId: uniqueId,
      extracted: extracted,
      message: messageText,
      attachmentLink: attachmentLink,
    });
  } catch (err) {
    console.error('doPost error:', err);
    return jsonResponse({ status: 'error', error: err.message });
  }
}

function emptyExtraction() {
  return {
    supplierName: '',
    invoiceNumber: '',
    invoiceDate: '',
    vehicleRegistrationNumber: '',
    quantityInKg: null,
    purchaseRatePerKg: null,
    totalInvoiceAmount: null,
  };
}

function generateNextUniqueId(sheet, dateObj) {
  const year = Utilities.formatDate(dateObj || new Date(), 'Asia/Kolkata', 'yyyy');
  const prefix = 'RKD_' + year + '_B_A_';
  const lastRow = sheet.getLastRow();
  let maxNum = 0;

  if (lastRow > 1) {
    const idValues = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
    for (let i = 0; i < idValues.length; i++) {
      const val = String(idValues[i][0] || '').trim();
      if (val.indexOf(prefix) === 0) {
        const num = parseInt(val.slice(prefix.length), 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }
  }

  return prefix + (maxNum + 1);
}

/**
 * Extracts sender identifier from MayTAPI payload.
 */
function extractSenderRaw(payload) {
  if (payload.user && payload.user.phone) return String(payload.user.phone);
  if (payload.user && payload.user.id) return String(payload.user.id);
  if (payload.conversation) return String(payload.conversation);
  return '';
}

/**
 * Checks whether the sender matches the allowed 10-digit Indian number (with or without +91 / 91).
 */
function isAllowedIndianNumber(rawSender) {
  const digits = String(rawSender || '').replace(/\D/g, '');
  return (
    digits === CONFIG.ALLOWED_PHONE_10_DIGIT ||
    digits === '91' + CONFIG.ALLOWED_PHONE_10_DIGIT
  );
}

/**
 * Prevents duplicate rows if MayTAPI retries a webhook delivery.
 */
function isDuplicateMessage(messageId) {
  const cache = CacheService.getScriptCache();
  const key = 'msg_' + String(messageId);
  if (cache.get(key)) {
    return true;
  }
  cache.put(key, '1', 21600);
  return false;
}

/**
 * Extracts text or media caption from a MayTAPI message object.
 */
function extractMessageText(msg) {
  if (msg.text) return String(msg.text).trim();
  if (msg.caption) return String(msg.caption).trim();
  return '';
}

/**
 * Downloads media from MayTAPI's temporary URL and saves it to the target Google Drive folder.
 */
function saveAttachmentToDrive(mediaUrl, originalFilename, mimeType) {
  const response = UrlFetchApp.fetch(mediaUrl, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) {
    throw new Error('Failed to download media. HTTP ' + response.getResponseCode());
  }

  const blob = response.getBlob();
  const resolvedMime = mimeType || blob.getContentType() || 'application/octet-stream';
  const filename = buildFilename(originalFilename, resolvedMime);
  blob.setName(filename);

  const folder = DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
  const file = folder.createFile(blob);

  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (sharingErr) {
    console.warn('Could not update sharing permissions:', sharingErr.message);
  }

  return {
    url: file.getUrl(),
    blob: blob,
    mimeType: resolvedMime,
    filename: filename,
  };
}

/**
 * Builds a clean filename using original name or timestamp + MIME extension.
 */
function buildFilename(originalFilename, mimeType) {
  if (originalFilename && String(originalFilename).trim()) {
    return String(originalFilename).trim();
  }
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const ext = MIME_EXTENSIONS[mimeType] || MIME_EXTENSIONS[cleanMime] || '';
  const stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyyMMdd_HHmmss');
  return 'whatsapp_' + stamp + ext;
}

/**
 * Calls Gemini AI to extract structured invoice fields from Image, PDF, Excel (.xlsx), or CSV.
 */
function extractInvoiceWithGemini(blob, mimeType, filename, captionText) {
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const lowerName = String(filename || '').toLowerCase();
  const parts = [];

  let prompt = EXTRACTION_PROMPT;
  if (captionText) {
    prompt += '\n\nAdditional WhatsApp caption from sender: ' + captionText;
  }

  if (cleanMime.indexOf('image/') === 0 || cleanMime === 'application/pdf') {
    parts.push({ text: prompt });
    parts.push({
      inline_data: {
        mime_type: cleanMime,
        data: Utilities.base64Encode(blob.getBytes()),
      },
    });
  } else if (
    cleanMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    lowerName.endsWith('.xlsx')
  ) {
    const excelText = parseXlsxToText(blob);
    parts.push({ text: prompt + '\n\nExcel File Content:\n' + excelText });
  } else if (cleanMime === 'text/csv' || cleanMime === 'text/plain' || lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
    parts.push({ text: prompt + '\n\nFile Content:\n' + blob.getDataAsString() });
  } else {
    throw new Error('Unsupported file type for AI extraction: ' + cleanMime);
  }

  const requestBody = {
    contents: [{ parts: parts }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: INVOICE_RESPONSE_SCHEMA,
    },
  };

  try {
    return callGeminiModel(CONFIG.GEMINI_PRIMARY_MODEL, requestBody);
  } catch (primaryErr) {
    console.warn('Primary model failed, falling back to ' + CONFIG.GEMINI_FALLBACK_MODEL + ':', primaryErr.message);
    return callGeminiModel(CONFIG.GEMINI_FALLBACK_MODEL, requestBody);
  }
}

/**
 * Executes Gemini generateContent API call and parses JSON output.
 */
function callGeminiModel(modelName, requestBody) {
  const apiKey =
    PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') ||
    CONFIG.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'PASTE_YOUR_GEMINI_API_KEY_HERE') {
    throw new Error('GEMINI_API_KEY is not set in CONFIG or Script Properties.');
  }

  const url =
    'https://generativelanguage.googleapis.com/v1beta/models/' +
    modelName +
    ':generateContent?key=' +
    encodeURIComponent(apiKey);

  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(requestBody),
    muteHttpExceptions: true,
  });

  const code = res.getResponseCode();
  const bodyText = res.getContentText();
  if (code !== 200) {
    throw new Error('Gemini HTTP ' + code + ': ' + bodyText.slice(0, 300));
  }

  const json = JSON.parse(bodyText);
  const text =
    json.candidates &&
    json.candidates[0] &&
    json.candidates[0].content &&
    json.candidates[0].content.parts &&
    json.candidates[0].content.parts[0] &&
    json.candidates[0].content.parts[0].text;

  if (!text) {
    throw new Error('Empty response from Gemini');
  }

  return JSON.parse(text);
}

/**
 * Pure Apps Script .xlsx parser using Utilities.unzip + XmlService (no extra Drive API needed).
 */
function parseXlsxToText(blob) {
  const zipBlob = blob.setContentType('application/zip');
  const entries = Utilities.unzip(zipBlob);
  const entryMap = {};
  for (let i = 0; i < entries.length; i++) {
    entryMap[entries[i].getName()] = entries[i];
  }

  const sharedStrings = [];
  if (entryMap['xl/sharedStrings.xml']) {
    const ssDoc = XmlService.parse(entryMap['xl/sharedStrings.xml'].getDataAsString());
    const siNodes = ssDoc.getRootElement().getChildren();
    for (let i = 0; i < siNodes.length; i++) {
      sharedStrings.push(extractXmlText(siNodes[i]));
    }
  }

  const sheetNames = Object.keys(entryMap)
    .filter(function (n) { return n.indexOf('xl/worksheets/sheet') === 0 && n.endsWith('.xml'); })
    .sort();

  const lines = [];
  for (let s = 0; s < sheetNames.length; s++) {
    lines.push('--- Sheet: ' + sheetNames[s] + ' ---');
    const sheetDoc = XmlService.parse(entryMap[sheetNames[s]].getDataAsString());
    const ns = sheetDoc.getRootElement().getNamespace();
    const sheetData = sheetDoc.getRootElement().getChild('sheetData', ns);
    if (!sheetData) continue;

    const rows = sheetData.getChildren('row', ns);
    for (let r = 0; r < rows.length; r++) {
      const cells = rows[r].getChildren('c', ns);
      const rowVals = [];
      for (let c = 0; c < cells.length; c++) {
        const cell = cells[c];
        const typeAttr = cell.getAttribute('t');
        const cellType = typeAttr ? typeAttr.getValue() : '';
        const vNode = cell.getChild('v', ns);
        let val = vNode ? vNode.getText() : '';
        if (cellType === 's' && val !== '') {
          val = sharedStrings[parseInt(val, 10)] || '';
        } else if (cellType === 'inlineStr') {
          const isNode = cell.getChild('is', ns);
          val = isNode ? extractXmlText(isNode) : '';
        }
        rowVals.push(val);
      }
      if (rowVals.join('').trim() !== '') {
        lines.push(rowVals.join(' | '));
      }
    }
  }

  return lines.join('\n');
}

function extractXmlText(node) {
  let out = node.getText() || '';
  const children = node.getChildren();
  for (let i = 0; i < children.length; i++) {
    out += extractXmlText(children[i]);
  }
  return out;
}

/**
 * Generates the next RKD_<Year>_B_A_<N> Unique ID and appends the row safely using a script lock.
 */
function appendToExtractorSheet(rowValues, dateObj) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
    if (!sheet) {
      throw new Error('Sheet tab not found: ' + CONFIG.SHEET_NAME);
    }
    const uniqueId = generateNextUniqueId(sheet, dateObj);
    rowValues[1] = uniqueId;
    sheet.appendRow(rowValues);
    return uniqueId;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Helper to return JSON HTTP responses.
 */
function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/**
 * Run this from the Apps Script editor if you ever need to re-register the MayTAPI webhook.
 */
function setMaytapiWebhook() {
  if (!CONFIG.WEB_APP_URL || CONFIG.WEB_APP_URL.indexOf('https://script.google.com/') !== 0) {
    throw new Error('Please set CONFIG.WEB_APP_URL to your deployed Google Apps Script Web App URL first.');
  }

  const endpoint =
    'https://api.maytapi.com/api/' + CONFIG.MAYTAPI_PRODUCT_ID + '/setWebhook';

  const res = UrlFetchApp.fetch(endpoint, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-maytapi-key': CONFIG.MAYTAPI_TOKEN,
    },
    payload: JSON.stringify({
      webhook: CONFIG.WEB_APP_URL,
    }),
    muteHttpExceptions: true,
  });

  Logger.log('HTTP Status: ' + res.getResponseCode());
  Logger.log('Response: ' + res.getContentText());
}

/**
 * Run this from the Apps Script editor to test Sheet append with all 11 columns.
 */
function testExtraction() {
  const now = new Date();
  appendToExtractorSheet([
    Utilities.formatDate(now, 'Asia/Kolkata', 'dd/MM/yyyy HH:mm:ss'),
    '',
    'TEST SUPPLIER',
    'TEST-001',
    '11-12-2026',
    'HR62A2938',
    18240,
    5.9,
    107616,
    'Test message from Apps Script',
    'https://drive.google.com/drive/folders/' + CONFIG.DRIVE_FOLDER_ID,
  ], now);
  Logger.log('Test row added to ' + CONFIG.SHEET_NAME);
}
