/**
 * DRT-HEAD-OFFICE-OPS | Requisition Email, Discord Notifier & Bot Web App API
 * Spreadsheet: https://docs.google.com/spreadsheets/d/10weLY_MAHcDZdZhynGGEXem-R24YdiAbKU2s8uJ8Q68/edit
 *
 * SETUP INSTRUCTIONS:
 * 1. Open your Google Sheet -> Extensions -> Apps Script -> paste into Code.gs -> Save (Ctrl+S).
 * 2. Set BOT_API_SECRET below (must match BOT_API_SECRET in your Discord bot's .env).
 * 3. Deploy -> Manage deployments -> Edit (pencil icon) -> Version: "New version" -> Deploy
 *    (re-deploying as New version is required whenever you update Code.gs!).
 * 4. Authorize Drive permissions when prompted so uploaded invoices save to Google Drive.
 */

const CEO_EMAIL = 'mmonirz.dev@gmail.com';
const BOT_API_SECRET = 'drt_ops_secret_2k26_5545646';
const INVOICE_FOLDER_NAME = 'DRT-HEAD-OFFICE-OPS Invoices';

// Channel 1: New Requisition alerts (sent with CEO email)
const DISCORD_WEBHOOK_URL = 'https://discord.com/api/webhooks/1575804991434788887/0COMrQiX2f2TRvfnv9yPG7N8tPjsQuZMhS1oXO25KmAJj8tNbFp3O_g7Gz1D-VZAUD9s';

// Channel 2: Requisition Update alerts (CEO Approved / On Hold / Rejected & Completed - no email)
const DISCORD_UPDATE_WEBHOOK_URL = 'https://discord.com/api/webhooks/1575832565032558714/DPS5cG201LyohW-teFEW8n3xahdoQYpkHSW-2rhj9-OJ14_FLr0ugE_rum2noaStKfZk';

const SHEET_NAME = 'Requisition Log';
const SPREADSHEET_URL = 'https://docs.google.com/spreadsheets/d/10weLY_MAHcDZdZhynGGEXem-R24YdiAbKU2s8uJ8Q68/edit';

// Column indexes (1-based) in "Requisition Log"
const COL = {
  REQ_ID: 1,            // A
  REQ_DATE: 2,          // B
  ITEM: 3,              // C
  OFFICE: 4,            // D
  CATEGORY: 5,          // E
  DEPARTMENT: 6,        // F
  REQ_BY: 7,            // G
  ASSIGNED_TO: 8,       // H
  TARGET_DATE: 9,       // I
  CEO_APPROVAL: 10,     // J
  CEO_DATE: 11,         // K
  CEO_REMARKS: 12,      // L
  STATUS: 13,           // M
  DONE: 14,             // N
  COMPLETE_DATE: 15,    // O
  BUDGET: 16,           // P
  COMPLETED_AMT: 17,    // Q
  VARIANCE: 18,         // R
  NOTES: 19,            // S
  INVOICE: 20           // T
};

/**
 * Web App Endpoint for Discord Bot (POST JSON)
 */
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    if (BOT_API_SECRET !== 'CHANGE_THIS_TO_A_SECRET_KEY' && body.secret !== BOT_API_SECRET) {
      return jsonResponse({ ok: false, error: 'Unauthorized: invalid API secret.' });
    }

    const ss = SpreadsheetApp.openById('10weLY_MAHcDZdZhynGGEXem-R24YdiAbKU2s8uJ8Q68');
    const sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) return jsonResponse({ ok: false, error: `Sheet "${SHEET_NAME}" not found.` });

    const action = String(body.action || '').trim();
    if (action === 'submit') return handleBotSubmit(sheet, body);
    if (action === 'ceo_decision') return handleBotCeoDecision(sheet, body);
    if (action === 'complete') return handleBotComplete(sheet, body);

    return jsonResponse({ ok: false, error: `Unknown action: ${action}` });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

function handleBotSubmit(sheet, body) {
  const item = String(body.item || '').trim();
  const office = String(body.office || '').trim();
  const category = String(body.category || '').trim();
  const department = String(body.department || '').trim();
  const reqBy = String(body.reqBy || '').trim();
  const targetDate = String(body.targetDate || '').trim();
  const numericBudget = parseBudget(body.budget);

  if (!item) return jsonResponse({ ok: false, error: 'Requirement / Item is required.' });
  if (numericBudget === null) return jsonResponse({ ok: false, error: 'Valid numeric Budget (৳) is required.' });

  const itemsCol = sheet.getRange(2, COL.ITEM, 199, 1).getValues();
  let targetRow = -1;
  for (let i = 0; i < itemsCol.length; i++) {
    if (!String(itemsCol[i][0] || '').trim()) {
      targetRow = i + 2;
      break;
    }
  }
  if (targetRow === -1) return jsonResponse({ ok: false, error: 'Requisition Log is full (rows 2–200).' });

  const reqId = generateNextReqId(sheet);
  const now = new Date();

  sheet.getRange(targetRow, COL.REQ_ID).setValue(reqId);
  sheet.getRange(targetRow, COL.REQ_DATE).setValue(now).setNumberFormat('yyyy-mm-dd hh:mm');
  sheet.getRange(targetRow, COL.ITEM).setValue(item);
  sheet.getRange(targetRow, COL.OFFICE).setValue(office);
  sheet.getRange(targetRow, COL.CATEGORY).setValue(category);
  sheet.getRange(targetRow, COL.DEPARTMENT).setValue(department);
  sheet.getRange(targetRow, COL.REQ_BY).setValue(reqBy);
  if (targetDate) sheet.getRange(targetRow, COL.TARGET_DATE).setValue(targetDate);
  sheet.getRange(targetRow, COL.CEO_APPROVAL).setValue('Pending');
  sheet.getRange(targetRow, COL.DONE).setValue(false);
  sheet.getRange(targetRow, COL.BUDGET).setValue(numericBudget);
  SpreadsheetApp.flush();

  const props = PropertiesService.getScriptProperties();
  props.setProperty(`notified_row_${targetRow}`, now.toISOString());

  const budgetFormatted = `৳${numericBudget.toLocaleString('en-US')}`;
  sendCeoEmail({
    reqId, item, office, category, department, reqBy, assignedTo: 'Unassigned', targetDate, budgetFormatted, notes: 'Submitted via Discord'
  });
  sendDiscordAlert({
    title: '🆕 New Requisition Pending CEO Approval',
    color: 15158332,
    reqId, item, office, category, department, reqBy, assignedTo: 'Unassigned', targetDate, budgetFormatted, status: 'Pending Approval', notes: 'Submitted via Discord'
  }, DISCORD_WEBHOOK_URL);

  return jsonResponse({
    ok: true,
    reqId,
    status: 'Pending Approval',
    ceoApproval: 'Pending',
    item,
    office,
    category,
    department,
    reqBy,
    targetDate,
    budgetFormatted
  });
}

function handleBotCeoDecision(sheet, body) {
  const reqId = String(body.reqId || '').trim().toUpperCase();
  const decision = String(body.decision || '').trim();
  const ceoRemarks = String(body.ceoRemarks || '').trim();
  const assignedTo = String(body.assignedTo || '').trim();

  if (!reqId) return jsonResponse({ ok: false, error: 'Requisition ID is required.' });
  if (!['Approved', 'On Hold', 'Rejected'].includes(decision)) {
    return jsonResponse({ ok: false, error: 'Decision must be Approved, On Hold, or Rejected.' });
  }
  if (['On Hold', 'Rejected'].includes(decision) && !ceoRemarks) {
    return jsonResponse({ ok: false, error: `CEO Remarks / Reason is required when marking ${decision}.` });
  }

  const row = findRowByReqId(sheet, reqId);
  if (row === -1) return jsonResponse({ ok: false, error: `Requisition ID "${reqId}" not found.` });

  const rowValues = sheet.getRange(row, 1, 1, 19).getValues()[0];
  const isDone = rowValues[COL.DONE - 1] === true;
  const completeDate = rowValues[COL.COMPLETE_DATE - 1];
  const completedAmt = parseBudget(rowValues[COL.COMPLETED_AMT - 1]);

  if ((isDone || completeDate) && completedAmt !== null && decision !== 'Approved') {
    return jsonResponse({ ok: false, error: `${reqId} is already Completed and cannot be changed from Approved.` });
  }

  sheet.getRange(row, COL.CEO_APPROVAL).setValue(decision);
  sheet.getRange(row, COL.CEO_DATE).setValue(new Date()).setNumberFormat('yyyy-mm-dd hh:mm');
  if (ceoRemarks) sheet.getRange(row, COL.CEO_REMARKS).setValue(ceoRemarks);
  if (assignedTo) sheet.getRange(row, COL.ASSIGNED_TO).setValue(assignedTo);
  SpreadsheetApp.flush();

  const updated = sheet.getRange(row, 1, 1, 19).getValues()[0];
  const item = String(updated[COL.ITEM - 1] || '').trim();
  const office = String(updated[COL.OFFICE - 1] || '').trim();
  const category = String(updated[COL.CATEGORY - 1] || '').trim();
  const department = String(updated[COL.DEPARTMENT - 1] || '').trim();
  const reqBy = String(updated[COL.REQ_BY - 1] || '').trim();
  const finalAssigned = String(updated[COL.ASSIGNED_TO - 1] || '').trim();
  const targetDate = formatDateValue(updated[COL.TARGET_DATE - 1], false);
  const numericBudget = parseBudget(updated[COL.BUDGET - 1]);
  const budgetFormatted = numericBudget !== null ? `৳${numericBudget.toLocaleString('en-US')}` : 'N/A';
  const status = decision === 'Approved' ? 'In Progress' : (decision === 'Rejected' ? 'Cancelled' : 'On Hold');

  const configMap = {
    'Approved': { title: '✅ CEO Approved Requisition', color: 3447003 },
    'On Hold':  { title: '⏸️ CEO Put Requisition On Hold', color: 16776960 },
    'Rejected': { title: '❌ CEO Rejected Requisition', color: 15158332 }
  };

  sendDiscordAlert({
    title: configMap[decision].title,
    color: configMap[decision].color,
    reqId, item, office, category, department, reqBy, assignedTo: finalAssigned, targetDate, budgetFormatted,
    status,
    notes: ceoRemarks ? `CEO Reason: ${ceoRemarks}` : String(updated[COL.NOTES - 1] || '')
  }, DISCORD_UPDATE_WEBHOOK_URL);

  return jsonResponse({ ok: true, reqId, item, decision, status, assignedTo: finalAssigned, ceoRemarks });
}

function handleBotComplete(sheet, body) {
  const reqId = String(body.reqId || '').trim().toUpperCase();
  const completedAmt = parseBudget(body.completedAmount);
  const notes = String(body.notes || '').trim();

  if (!reqId) return jsonResponse({ ok: false, error: 'Requisition ID is required.' });
  if (completedAmt === null) return jsonResponse({ ok: false, error: 'Valid numeric Completed Amount (৳) is required.' });

  const row = findRowByReqId(sheet, reqId);
  if (row === -1) return jsonResponse({ ok: false, error: `Requisition ID "${reqId}" not found.` });

  const rowValues = sheet.getRange(row, 1, 1, 19).getValues()[0];
  const ceoApproval = String(rowValues[COL.CEO_APPROVAL - 1] || 'Pending').trim();
  if (ceoApproval !== 'Approved') {
    return jsonResponse({ ok: false, error: `${reqId} has CEO Approval "${ceoApproval}". Only Approved (In Progress) requisitions can be completed.` });
  }

  // Optional Invoice Upload to Google Drive
  let invoiceUrl = '';
  if (body.invoiceBase64 && body.invoiceName) {
    invoiceUrl = saveInvoiceToDrive(reqId, body.invoiceName, body.invoiceMimeType, body.invoiceBase64);
    sheet.getRange(row, COL.INVOICE).setFormula(`=HYPERLINK("${invoiceUrl}", "View Invoice")`);
  }

  sheet.getRange(row, COL.COMPLETED_AMT).setValue(completedAmt);
  sheet.getRange(row, COL.DONE).setValue(true);
  sheet.getRange(row, COL.COMPLETE_DATE).setValue(new Date()).setNumberFormat('yyyy-mm-dd hh:mm');
  if (notes) sheet.getRange(row, COL.NOTES).setValue(notes);
  SpreadsheetApp.flush();

  const item = String(rowValues[COL.ITEM - 1] || '').trim();
  const office = String(rowValues[COL.OFFICE - 1] || '').trim();
  const category = String(rowValues[COL.CATEGORY - 1] || '').trim();
  const department = String(rowValues[COL.DEPARTMENT - 1] || '').trim();
  const reqBy = String(rowValues[COL.REQ_BY - 1] || '').trim();
  const assignedTo = String(rowValues[COL.ASSIGNED_TO - 1] || '').trim();
  const targetDate = formatDateValue(rowValues[COL.TARGET_DATE - 1], false);
  const amtFormatted = `৳${completedAmt.toLocaleString('en-US')}`;

  const baseNotes = notes || String(rowValues[COL.NOTES - 1] || '');
  const discordNotes = invoiceUrl
    ? `${baseNotes ? baseNotes + '\n' : ''}📄 Invoice: [View in Drive](${invoiceUrl})`
    : baseNotes;

  sendDiscordAlert({
    title: '🏁 Requisition Completed',
    color: 3066993,
    reqId, item, office, category, department, reqBy, assignedTo, targetDate,
    budgetFormatted: amtFormatted,
    status: 'Completed',
    notes: discordNotes
  }, DISCORD_UPDATE_WEBHOOK_URL);

  return jsonResponse({
    ok: true,
    reqId,
    item,
    status: 'Completed',
    completedAmtFormatted: amtFormatted,
    invoiceUrl
  });
}

/**
 * Saves an uploaded invoice (JPG, PNG, or PDF) to a dedicated Google Drive folder
 */
function saveInvoiceToDrive(reqId, originalName, mimeType, base64Data) {
  if (!base64Data || typeof base64Data !== 'string') {
    const keyInfo = (base64Data && typeof base64Data === 'object') ? Object.keys(base64Data).join(', ') : 'n/a';
    console.error(`saveInvoiceToDrive invalid base64Data | types -> reqId: ${typeof reqId}, originalName: ${typeof originalName}, mimeType: ${typeof mimeType}, base64Data: ${typeof base64Data}, keys: ${keyInfo}`);
    throw new Error('Invoice file data (base64Data) is required.');
  }

  const folders = DriveApp.getFoldersByName(INVOICE_FOLDER_NAME);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(INVOICE_FOLDER_NAME);

  const cleanedBase64 = base64Data.replace(/^data:[^;]+;base64,/, '').trim();
  const bytes = Utilities.base64Decode(cleanedBase64);
  if (!bytes || bytes.length === 0) {
    throw new Error('Decoded invoice file data is empty.');
  }

  const safeName = `${reqId}_${String(originalName || 'invoice').replace(/[^\w.\-]/g, '_')}`;
  const blob = Utilities.newBlob(bytes, mimeType || 'application/octet-stream', safeName);
  const file = folder.createFile(blob);

  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    console.log('Could not set public link sharing (Workspace policy): ' + err.message);
  }

  return file.getUrl();
}

function findRowByReqId(sheet, reqId) {
  const ids = sheet.getRange(2, COL.REQ_ID, 199, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || '').trim().toUpperCase() === reqId) {
      return i + 2;
    }
  }
  return -1;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Run manually to test Email + New Requisition Discord channel.
 */
function testNotification() {
  const sample = {
    reqId: 'TEST-001',
    item: 'Test Notification Check',
    office: 'Head Office (DHK)',
    category: 'IT & Hardware',
    department: 'HR & Admin',
    reqBy: 'Mohammad Moniruzzaman',
    assignedTo: 'Nabil',
    targetDate: '2026-12-01',
    budgetFormatted: '৳10,000',
    status: 'Pending Approval',
    notes: 'Manual test from Apps Script'
  };

  sendCeoEmail(sample);
  sendDiscordAlert({
    title: '🧪 Test Alert: New Requisition Channel Connected',
    color: 3447003,
    ...sample
  }, DISCORD_WEBHOOK_URL);
}

/**
 * Run manually to test the Requisition Update Discord channel (no email).
 */
function testUpdateNotification() {
  sendDiscordAlert({
    title: '🧪 Test Alert: Requisition Update Channel Connected',
    color: 3066993,
    reqId: 'TEST-001',
    item: 'Test CEO Decision Update',
    office: 'Head Office (DHK)',
    category: 'IT & Hardware',
    department: 'HR & Admin',
    reqBy: 'Mohammad Moniruzzaman',
    assignedTo: 'Nabil',
    targetDate: '2026-12-01',
    budgetFormatted: '৳10,000',
    status: 'In Progress',
    notes: 'CEO Approved — ready for procurement'
  }, DISCORD_UPDATE_WEBHOOK_URL);
}

/**
 * Installable On-Edit Trigger Handler (for manual edits inside Google Sheets)
 */
function onRequisitionEdit(e) {
  if (!e || !e.range) return;

  const sheet = e.range.getSheet();
  if (sheet.getName() !== SHEET_NAME) return;

  const row = e.range.getRow();
  if (row < 2 || row > 200) return;

  const editedCol = e.range.getColumn();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();

  let rowValues = sheet.getRange(row, 1, 1, 19).getValues()[0];
  let reqId = String(rowValues[COL.REQ_ID - 1] || '').trim();
  const item = String(rowValues[COL.ITEM - 1] || '').trim();

  if (!item) {
    props.deleteProperty(`notified_row_${row}`);
    return;
  }

  if (editedCol === COL.ITEM) {
    if (!reqId) {
      reqId = generateNextReqId(sheet);
      sheet.getRange(row, COL.REQ_ID).setValue(reqId);
    }
    if (!rowValues[COL.REQ_DATE - 1]) {
      sheet.getRange(row, COL.REQ_DATE).setValue(new Date()).setNumberFormat('yyyy-mm-dd hh:mm');
    }
    if (!rowValues[COL.CEO_APPROVAL - 1]) {
      sheet.getRange(row, COL.CEO_APPROVAL).setValue('Pending');
    }
    rowValues = sheet.getRange(row, 1, 1, 19).getValues()[0];
  }

  const office = String(rowValues[COL.OFFICE - 1] || '').trim();
  const category = String(rowValues[COL.CATEGORY - 1] || '').trim();
  const department = String(rowValues[COL.DEPARTMENT - 1] || '').trim();
  const reqBy = String(rowValues[COL.REQ_BY - 1] || '').trim();
  const assignedTo = String(rowValues[COL.ASSIGNED_TO - 1] || '').trim();
  const targetDate = formatDateValue(rowValues[COL.TARGET_DATE - 1], false);
  const ceoApproval = String(rowValues[COL.CEO_APPROVAL - 1] || 'Pending').trim();
  const ceoRemarks = String(rowValues[COL.CEO_REMARKS - 1] || '').trim();
  const isDone = rowValues[COL.DONE - 1] === true;
  const completeDate = rowValues[COL.COMPLETE_DATE - 1];
  const budget = rowValues[COL.BUDGET - 1];
  const completedAmt = parseBudget(rowValues[COL.COMPLETED_AMT - 1]);
  const notes = String(rowValues[COL.NOTES - 1] || '').trim();

  const isAlreadyCompleted = (isDone || completeDate) && completedAmt !== null;
  if (editedCol === COL.CEO_APPROVAL && isAlreadyCompleted && ceoApproval !== 'Approved') {
    sheet.getRange(row, COL.CEO_APPROVAL).setValue('Approved');
    ss.toast('Completed requisitions cannot be changed from Approved.', 'Action Blocked', 5);
    return;
  }

  if ((editedCol === COL.DONE && isDone) || (editedCol === COL.COMPLETE_DATE && completeDate)) {
    if (ceoApproval !== 'Approved') {
      sheet.getRange(row, COL.DONE).setValue(false);
      if (editedCol === COL.COMPLETE_DATE) sheet.getRange(row, COL.COMPLETE_DATE).clearContent();
      ss.toast('Only Approved (In Progress) requisitions can be marked Completed.', 'Action Blocked', 5);
      return;
    }
    if (completedAmt === null) {
      sheet.getRange(row, COL.DONE).setValue(false);
      if (editedCol === COL.COMPLETE_DATE) sheet.getRange(row, COL.COMPLETE_DATE).clearContent();
      ss.toast('Please enter Completed Amount (৳) in Column Q before marking as Completed.', 'Amount Required', 5);
      return;
    }
  }

  if (editedCol === COL.CEO_APPROVAL && ['Approved', 'On Hold', 'Rejected'].includes(ceoApproval)) {
    sheet.getRange(row, COL.CEO_DATE).setValue(new Date()).setNumberFormat('yyyy-mm-dd hh:mm');
  }

  if (editedCol === COL.DONE) {
    if (isDone) {
      sheet.getRange(row, COL.COMPLETE_DATE).setValue(new Date()).setNumberFormat('yyyy-mm-dd hh:mm');
    } else {
      sheet.getRange(row, COL.COMPLETE_DATE).clearContent();
    }
  }

  const numericBudget = parseBudget(budget);
  const hasBudget = numericBudget !== null;
  const notifyKey = `notified_row_${row}`;

  if (hasBudget && (ceoApproval === 'Pending' || ceoApproval === '') && !props.getProperty(notifyKey)) {
    const budgetFormatted = `৳${numericBudget.toLocaleString('en-US')}`;
    sendCeoEmail({ reqId, item, office, category, department, reqBy, assignedTo, targetDate, budgetFormatted, notes });
    sendDiscordAlert({
      title: `🆕 New Requisition Pending CEO Approval`,
      color: 15158332,
      reqId, item, office, category, department, reqBy, assignedTo, targetDate, budgetFormatted, status: 'Pending Approval', notes
    }, DISCORD_WEBHOOK_URL);
    props.setProperty(notifyKey, new Date().toISOString());
    return;
  }

  if (editedCol === COL.CEO_APPROVAL && ceoApproval === 'Approved') {
    const budgetFormatted = hasBudget ? `৳${numericBudget.toLocaleString('en-US')}` : 'N/A';
    sendDiscordAlert({
      title: '✅ CEO Approved Requisition',
      color: 3447003,
      reqId, item, office, category, department, reqBy, assignedTo, targetDate, budgetFormatted,
      status: 'In Progress',
      notes: ceoRemarks ? `CEO Remarks: ${ceoRemarks}` : notes
    }, DISCORD_UPDATE_WEBHOOK_URL);
    return;
  }

  if (editedCol === COL.CEO_APPROVAL && ['On Hold', 'Rejected'].includes(ceoApproval) && !ceoRemarks) {
    ss.toast(`Please enter the ${ceoApproval} reason in "CEO Remarks / Reason" (Col L) to send the Discord notification.`, 'Reason Required', 6);
    return;
  }

  const shouldSendHoldOrReject =
    (editedCol === COL.CEO_APPROVAL && ['On Hold', 'Rejected'].includes(ceoApproval) && ceoRemarks !== '') ||
    (editedCol === COL.CEO_REMARKS && ['On Hold', 'Rejected'].includes(ceoApproval) && ceoRemarks !== '');

  if (shouldSendHoldOrReject) {
    const budgetFormatted = hasBudget ? `৳${numericBudget.toLocaleString('en-US')}` : 'N/A';
    const isRejected = ceoApproval === 'Rejected';
    sendDiscordAlert({
      title: isRejected ? '❌ CEO Rejected Requisition' : '⏸️ CEO Put Requisition On Hold',
      color: isRejected ? 15158332 : 16776960,
      reqId, item, office, category, department, reqBy, assignedTo, targetDate, budgetFormatted,
      status: isRejected ? 'Cancelled' : 'On Hold',
      notes: `CEO Reason: ${ceoRemarks}`
    }, DISCORD_UPDATE_WEBHOOK_URL);
    return;
  }

  if (editedCol === COL.DONE && isDone && completedAmt !== null) {
    const amtFormatted = `৳${completedAmt.toLocaleString('en-US')}`;
    sendDiscordAlert({
      title: `🏁 Requisition Completed`,
      color: 3066993,
      reqId, item, office, category, department, reqBy, assignedTo, targetDate, budgetFormatted: amtFormatted,
      status: 'Completed',
      notes
    }, DISCORD_UPDATE_WEBHOOK_URL);
  }
}

function generateNextReqId(sheet) {
  const year = new Date().getFullYear();
  const ids = sheet.getRange(2, COL.REQ_ID, 199, 1).getValues().flat();
  let maxNum = 0;
  ids.forEach(val => {
    const match = String(val || '').match(/REQ-\d{4}-(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  });
  return `REQ-${year}-${String(maxNum + 1).padStart(3, '0')}`;
}

function parseBudget(val) {
  if (val === '' || val === null || val === undefined) return null;
  if (typeof val === 'number' && !isNaN(val)) return val;
  const cleaned = String(val).replace(/[৳,\s]/g, '');
  const num = Number(cleaned);
  return cleaned !== '' && !isNaN(num) ? num : null;
}

function sendCeoEmail(data) {
  const subject = `[DRT-HEAD-OFFICE-OPS] New Requisition: ${data.item} (${data.budgetFormatted})`;
  const plainBody = [
    `New Requisition Pending CEO Approval`,
    ``,
    `Req ID: ${data.reqId}`,
    `Office: ${data.office || 'N/A'}`,
    `Requirement / Item: ${data.item}`,
    `Category: ${data.category || 'N/A'}`,
    `Department: ${data.department || 'N/A'}`,
    `Requisition By: ${data.reqBy || 'N/A'}`,
    `Assigned To: ${data.assignedTo || 'N/A'}`,
    `Targeted Complete: ${data.targetDate || 'N/A'}`,
    `Budget: ${data.budgetFormatted}`,
    `Notes / Vendor: ${data.notes || 'N/A'}`,
    ``,
    `Review & Approve in Google Sheets: ${SPREADSHEET_URL}`
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
      <div style="background: #1b2a4a; color: #ffffff; padding: 16px 20px;">
        <h2 style="margin: 0; font-size: 18px;">DRT-HEAD-OFFICE-OPS • New Requisition</h2>
        <p style="margin: 4px 0 0; font-size: 13px; color: #cfd8dc;">Pending CEO Approval</p>
      </div>
      <div style="padding: 20px;">
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr><td style="padding: 6px 0; color: #555;"><strong>Req ID:</strong></td><td>${escapeHtml(data.reqId)}</td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Office:</strong></td><td>${escapeHtml(data.office || 'N/A')}</td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Requirement:</strong></td><td><strong>${escapeHtml(data.item)}</strong></td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Category:</strong></td><td>${escapeHtml(data.category || 'N/A')}</td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Department:</strong></td><td>${escapeHtml(data.department || 'N/A')}</td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Requisition By:</strong></td><td>${escapeHtml(data.reqBy || 'N/A')}</td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Assigned To:</strong></td><td>${escapeHtml(data.assignedTo || 'N/A')}</td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Targeted Complete:</strong></td><td>${escapeHtml(data.targetDate || 'N/A')}</td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Budget:</strong></td><td><strong style="color: #c4211f;">${escapeHtml(data.budgetFormatted)}</strong></td></tr>
          <tr><td style="padding: 6px 0; color: #555;"><strong>Notes / Vendor:</strong></td><td>${escapeHtml(data.notes || 'N/A')}</td></tr>
        </table>
        <div style="margin-top: 20px;">
          <a href="${SPREADSHEET_URL}" style="background: #1b2a4a; color: #ffffff; padding: 10px 18px; text-decoration: none; border-radius: 5px; display: inline-block; font-weight: bold;">
            Open Requisition Tracker
          </a>
        </div>
      </div>
    </div>
  `;

  MailApp.sendEmail({ to: CEO_EMAIL, subject, body: plainBody, htmlBody });
}

function sendDiscordAlert(data, webhookUrl) {
  const targetUrl = webhookUrl || DISCORD_WEBHOOK_URL;
  if (!targetUrl || !targetUrl.startsWith('https://discord.com/api/webhooks/')) return;

  const payload = {
    username: 'DRT-HEAD-OFFICE-OPS',
    embeds: [{
      title: data.title,
      url: SPREADSHEET_URL,
      color: data.color,
      fields: [
        { name: 'Req ID', value: String(data.reqId), inline: true },
        { name: 'Office', value: data.office || 'N/A', inline: true },
        { name: 'Status', value: data.status || 'Pending Approval', inline: true },
        { name: 'Requirement / Item', value: data.item, inline: false },
        { name: 'Requisition By', value: data.reqBy || 'N/A', inline: true },
        { name: 'Assigned To', value: data.assignedTo || 'N/A', inline: true },
        { name: 'Amount / Budget', value: data.budgetFormatted, inline: true },
        { name: 'Targeted Complete', value: data.targetDate || 'N/A', inline: true },
        { name: 'Notes / Reason', value: data.notes || '—', inline: false }
      ],
      footer: { text: 'Dhiofur Rahman Travels • Head Office Ops' },
      timestamp: new Date().toISOString()
    }]
  };

  UrlFetchApp.fetch(targetUrl, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

function formatDateValue(val, includeTime) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), includeTime ? 'yyyy-MM-dd HH:mm' : 'yyyy-MM-dd');
  }
  return String(val);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
