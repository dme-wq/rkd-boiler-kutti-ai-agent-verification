/**
 * WhatsApp (MayTAPI) -> Google Sheet & Google Drive Extractor
 *
 * Receives incoming WhatsApp messages via MayTAPI webhook (doPost),
 * filters only messages from the allowed Indian number (9882830548),
 * saves any attachment to the target Google Drive folder, and appends
 * [Message, Attachment Link] to the "Extractor" tab in Google Sheets.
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

  // Paste your deployed Apps Script Web App URL here before running setMaytapiWebhook()
  WEB_APP_URL: 'PASTE_YOUR_DEPLOYED_WEB_APP_URL_HERE',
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

/**
 * Health check endpoint. Open your deployed Web App URL in a browser to verify it works.
 */
function doGet() {
  return jsonResponse({
    status: 'ok',
    service: 'WhatsApp MayTAPI Extractor',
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

    // Only process incoming message events
    if (payload.type !== 'message' || !payload.message) {
      return jsonResponse({ status: 'ignored', reason: 'not_a_message_event' });
    }

    // Verify MayTAPI Phone ID if present
    if (payload.phone_id && String(payload.phone_id) !== String(CONFIG.MAYTAPI_PHONE_ID)) {
      return jsonResponse({ status: 'ignored', reason: 'phone_id_mismatch' });
    }

    const msg = payload.message;

    // Ignore outgoing messages sent from the connected WhatsApp account itself
    if (msg.fromMe === true) {
      return jsonResponse({ status: 'ignored', reason: 'from_me' });
    }

    // Filter strictly by the allowed Indian phone number
    const senderRaw = extractSenderRaw(payload);
    if (!isAllowedIndianNumber(senderRaw)) {
      return jsonResponse({ status: 'ignored', reason: 'unauthorized_sender', sender: senderRaw });
    }

    // Deduplicate webhook retries by message ID
    if (msg.id && isDuplicateMessage(msg.id)) {
      return jsonResponse({ status: 'ignored', reason: 'duplicate_message', id: msg.id });
    }

    const messageText = extractMessageText(msg);
    let attachmentLink = '';

    if (msg.url) {
      attachmentLink = saveAttachmentToDrive(msg.url, msg.filename, msg.mime);
    }

    // Skip if neither text nor attachment was extracted
    if (!messageText && !attachmentLink) {
      return jsonResponse({ status: 'ignored', reason: 'empty_content' });
    }

    appendToExtractorSheet(messageText, attachmentLink);

    return jsonResponse({
      status: 'success',
      message: messageText,
      attachmentLink: attachmentLink,
    });
  } catch (err) {
    console.error('doPost error:', err);
    return jsonResponse({ status: 'error', error: err.message });
  }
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
  cache.put(key, '1', 21600); // 6 hours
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

  // Make file viewable via link so anyone opening the Google Sheet link can access it
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (sharingErr) {
    console.warn('Could not update sharing permissions:', sharingErr.message);
  }

  return file.getUrl();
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
 * Appends a row [Message, Attachment Link] to the Extractor tab safely using a script lock.
 */
function appendToExtractorSheet(messageText, attachmentLink) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
    if (!sheet) {
      throw new Error('Sheet tab not found: ' + CONFIG.SHEET_NAME);
    }
    sheet.appendRow([messageText, attachmentLink]);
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
 * Run this once from the Apps Script editor (after setting CONFIG.WEB_APP_URL)
 * to register your deployed Web App URL with MayTAPI.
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
 * Run this from the Apps Script editor to test Google Sheet & Drive access
 * before sending a real WhatsApp message.
 */
function testExtraction() {
  appendToExtractorSheet('Test message from Apps Script', 'https://drive.google.com/drive/folders/' + CONFIG.DRIVE_FOLDER_ID);
  Logger.log('Test row added to ' + CONFIG.SHEET_NAME);
}
