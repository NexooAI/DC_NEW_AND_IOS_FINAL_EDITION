/**
 * Payment Receipt HTML Template
 * Generates HTML content for savings & scheme payments (Single Page A4 Layout with Brand Logo)
 */

import { theme } from '../../constants/theme';
import { themeConfig } from '../../constants/theme.config';
import { formatDateTime } from '../../utils/dateTimeUtils';

export interface PaymentReceiptData {
    transactionId: string | number;
    paymentId: string | number;
    amountPaid: number;
    paymentDate: string;
    paymentMode?: string;
    paymentModeType?: string;
    orderId?: string;
    utrReference?: string;
    status?: string;
    goldRate?: number;
    goldWeight?: number;
    silverRate?: number;
    silverWeight?: number;
    rate?: number;
    weight?: number;
    isWeightScheme?: boolean;
    userName?: string;
    userMobile?: string;
    userEmail?: string;
    rewardAmount?: number;
    rewardGoldGrams?: number;
    maturityDate?: string;
    schemePlanTypeName?: string;
    schemeType?: string | number;
    metal?: string;
    schemeName?: string;
    installmentLabel?: string;
    missedDates?: string[];
    includeToday?: boolean;
    paymentCategory?: string;
    inversement?: {
        accountName: string;
        accountNo: string;
        schemeName: string;
        paymentFrequencyName?: string;
        schemePlanTypeName?: string;
        schemeType?: string | number;
        joiningDate: string;
        paymentStatus?: string;
        total_paid?: number;
        totalgoldweight?: number;
        current_goldrate?: number;
        current_silverrate?: number;
        silver_rate?: number;
        totalsilverweight?: number;
        end_date?: string;
        metal?: string;
        metalType?: string;
    };
    logoBase64?: string;
}

export const getSchemePlanTypeName = (type: any): string => {
    if (type === undefined || type === null || type === '') return 'Deposit';
    const str = String(type).trim().toLowerCase();
    if (str === '1' || str === 'fixed') return 'Fixed';
    if (str === '2' || str === 'flexi') return 'Flexi';
    if (str === '3' || str === 'hybrid') return 'Hybrid';
    if (str === '4' || str === 'old_gold' || str === 'old gold') return 'Old Gold';
    if (str === '5' || str === 'deposit' || str === 'one-time' || str.includes('deposit')) return 'Deposit';
    return str.charAt(0).toUpperCase() + str.slice(1);
};

export const generatePaymentReceiptHTML = (data: PaymentReceiptData): string => {
    const {
        transactionId,
        paymentId,
        amountPaid,
        paymentDate,
        paymentMode,
        paymentModeType,
        status,
        goldRate,
        goldWeight,
        silverRate,
        silverWeight,
        rate: passedRate,
        weight: passedWeight,
        isWeightScheme,
        userName,
        userMobile,
        userEmail,
        rewardAmount,
        rewardGoldGrams,
        inversement,
        logoBase64
    } = data;

    const rawSchemeType = data.schemePlanTypeName || data.schemeType || inversement?.schemePlanTypeName || inversement?.schemeType || (paymentId === '5' || paymentId === '1' || paymentId === '2' || paymentId === '3' || paymentId === '4' ? paymentId : null);
    const resolvedSchemeTypeName = getSchemePlanTypeName(rawSchemeType);

    // Accurate metal detection across all potential fields
    const combinedMetalInfo = String(
        data.metal ||
        data.schemeName ||
        inversement?.schemeName ||
        (inversement as any)?.metal ||
        (inversement as any)?.metalType ||
        (inversement as any)?.type ||
        (inversement as any)?.schemes?.metal ||
        ""
    ).toLowerCase();
    const isSilverReceipt = combinedMetalInfo.includes('silver');
    const metalName = isSilverReceipt ? 'Silver' : 'Gold';

    // Determine if this scheme accumulates weight (Weight scheme)
    // Fixed Chit (amount-based) and One-Time Deposit schemes do NOT accumulate weight/rate.
    let isWeightPlan = false;
    if (typeof isWeightScheme === 'boolean') {
        isWeightPlan = isWeightScheme;
    } else {
        const typeLower = resolvedSchemeTypeName.toLowerCase();
        if (typeLower === 'fixed' || typeLower === 'deposit') {
            isWeightPlan = false;
        } else {
            isWeightPlan = Boolean(
                passedWeight ||
                (isSilverReceipt
                    ? (silverWeight || silverRate)
                    : (goldWeight || goldRate))
            );
        }
    }

    let rate = 0;
    let weight = 0;

    if (isWeightPlan) {
        if (isSilverReceipt) {
            // For Silver scheme, strictly use silver rate and NEVER fall back to current_goldrate
            rate = Number(
                passedRate ||
                silverRate ||
                (inversement as any)?.current_silverrate ||
                (inversement as any)?.silver_rate ||
                0
            );
            weight = Number(
                passedWeight ||
                silverWeight ||
                (inversement as any)?.totalsilverweight ||
                0
            );
        } else {
            // For Gold scheme
            rate = Number(
                passedRate ||
                goldRate ||
                (inversement ? inversement.current_goldrate : 0)
            );
            weight = Number(
                passedWeight ||
                goldWeight ||
                (inversement ? inversement.totalgoldweight : 0)
            );
        }

        // Only compute fallback weight if weight is 0 and rate > 0 and amountPaid > 0
        if (rate > 0 && weight === 0 && amountPaid > 0) {
            weight = Number((amountPaid / rate).toFixed(3));
        } else if (weight > 0 && rate === 0 && amountPaid > 0) {
            rate = Math.round(amountPaid / weight);
        }
    }

    const formattedDate = (val: string) => {
        if (!val) return "";
        return formatDateTime(val);
    };

    const primaryColor = themeConfig.primaryColor || "#0e1e38";
    const secondaryColor = (themeConfig as any).secondaryColor || "#D4AF37";

    return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Payment Receipt - ${theme.constants.customerName}</title>
    <style>
        @page {
            size: A4 portrait;
            margin: 6mm 8mm;
        }
        html, body {
            margin: 0;
            padding: 0;
            font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
            color: #1a1a2e;
            background: #ffffff;
            font-size: 11px;
            line-height: 1.3;
        }
        .container {
            max-width: 100%;
            margin: 0 auto;
            border: 1.5px solid ${primaryColor};
            border-radius: 8px;
            overflow: hidden;
            box-shadow: none;
            page-break-inside: avoid;
        }
        .header {
            background: ${primaryColor};
            color: #ffffff;
            padding: 10px 16px;
            border-bottom: 2px solid ${secondaryColor};
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }
        .header-flex {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
        }
        .brand-name {
            font-size: 17px;
            font-weight: 800;
            letter-spacing: 1px;
            color: #FFD700;
            text-transform: uppercase;
            margin-bottom: 1px;
        }
        .brand-tagline {
            font-size: 9.5px;
            letter-spacing: 2px;
            color: #ffffff;
            opacity: 0.9;
            text-transform: uppercase;
            margin-bottom: 2px;
        }
        .company-address {
            font-size: 9.5px;
            color: rgba(255,255,255,0.95);
            line-height: 1.25;
        }
        .receipt-body {
            padding: 10px 16px;
        }
        .title-badge {
            text-align: center;
            margin-bottom: 8px;
        }
        .receipt-title {
            display: inline-block;
            background: #FAF5E8;
            color: ${primaryColor};
            border: 1px solid #D4AF37;
            padding: 3px 14px;
            border-radius: 14px;
            font-size: 11.5px;
            font-weight: bold;
            letter-spacing: 1px;
            text-transform: uppercase;
        }
        .greeting {
            font-size: 10.5px;
            color: #333;
            margin-bottom: 6px;
        }
        .table-section-heading {
            font-size: 10.5px;
            font-weight: bold;
            color: ${primaryColor};
            background-color: #F8F9FA;
            padding: 4px 8px;
            border-left: 3px solid #D4AF37;
            margin-top: 6px;
            margin-bottom: 4px;
            border-radius: 4px;
        }
        .details-table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 6px;
        }
        .details-table th, .details-table td {
            padding: 3.5px 8px;
            border-bottom: 1px solid #EAEAEA;
            font-size: 10px;
            text-align: left;
        }
        .details-table th {
            width: 42%;
            color: #555;
            font-weight: 600;
            background-color: #FAFAFA;
        }
        .details-table td {
            color: #111;
            font-weight: 500;
            word-break: break-word;
        }
        .highlight-amount {
            font-size: 12.5px;
            font-weight: bold;
            color: ${primaryColor};
        }
        .gold-badge {
            display: inline-block;
            background-color: #FFF9E6;
            color: #B8860B;
            border: 1px solid #FFE082;
            padding: 1px 6px;
            border-radius: 8px;
            font-weight: bold;
        }
        .silver-badge {
            display: inline-block;
            background-color: #F1F5F9;
            color: #475569;
            border: 1px solid #CBD5E1;
            padding: 1px 6px;
            border-radius: 8px;
            font-weight: bold;
        }
        .footer {
            background-color: #FDFBF7;
            border-top: 1px dashed #D4AF37;
            padding: 8px 16px;
            font-size: 9.5px;
            color: #555;
            page-break-inside: avoid;
        }
        .footer-thankyou {
            text-align: center;
            font-size: 10px;
            color: #333;
            margin-bottom: 4px;
            line-height: 1.25;
        }
        .footer-flex {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            margin-top: 4px;
        }
        .signature-box {
            text-align: right;
        }
        .signature-title {
            font-weight: bold;
            color: ${primaryColor};
            margin-top: 6px;
        }
    </style>
</head>
<body>
    <div class="container">
        <!-- Brand Header with Logo -->
        <div class="header">
            <div class="header-flex">
                <div style="flex: 0 0 auto;">
                    ${logoBase64 ? `<img src="${logoBase64}" alt="${theme.constants.customerName} Logo" style="max-height: 52px; width: auto; max-width: 140px; object-fit: contain;" />` : ''}
                </div>
                <div style="flex: 1; text-align: right;">
                    <div class="brand-name">${theme.constants.customerName}</div>
                    <div class="brand-tagline">Gold & Diamonds</div>
                    <div class="company-address">
                        ${theme.constants.address}<br/>
                        <strong>Mobile:</strong> ${theme.constants.mobile} | <strong>Email:</strong> ${theme.constants.email}
                    </div>
                </div>
            </div>
        </div>

        <div class="receipt-body">
            <!-- Title -->
            <div class="title-badge">
                <span class="receipt-title">Official Payment Receipt</span>
            </div>

            <!-- Greeting -->
            <div class="greeting">
                Dear <strong>${userName || "Valued Customer"}</strong>,
                We acknowledge with thanks the receipt of your payment as detailed below:
            </div>

            <!-- Transaction Details Table -->
            <div class="table-section-heading">Payment & Transaction Summary</div>
            <table class="details-table">
                <tr>
                    <th>Transaction ID</th>
                    <td><strong>${transactionId}</strong></td>
                </tr>
                ${data.orderId ? `<tr><th>Order ID</th><td>${data.orderId}</td></tr>` : ""}
                <tr>
                    <th>Scheme Type</th>
                    <td><strong>${resolvedSchemeTypeName}</strong></td>
                </tr>
                <tr>
                    <th>Amount Paid</th>
                    <td><span class="highlight-amount">₹${Number(amountPaid).toLocaleString('en-IN')}</span></td>
                </tr>
                <tr>
                    <th>Payment Date & Time</th>
                    <td>${formattedDate(paymentDate)}</td>
                </tr>
                ${data.installmentLabel ? `<tr><th>Installment</th><td><strong>${data.installmentLabel}</strong></td></tr>` : ""}
                ${data.paymentCategory ? `<tr><th>Payment Type</th><td><strong>${data.paymentCategory}</strong></td></tr>` : ""}
                ${Array.isArray(data.missedDates) && data.missedDates.length > 0 ? `<tr><th>Paid Missed Dates (${data.missedDates.length})${data.includeToday ? " + Today" : ""}</th><td>${data.missedDates.map((d) => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })).join(", ")}${data.includeToday ? ", + Today" : ""}</td></tr>` : ""}
                <tr>
                    <th>Payment Method</th>
                    <td>${(paymentMode || "UPI / NetBanking").toUpperCase()}${paymentModeType ? ` (${paymentModeType.toUpperCase()})` : ""}</td>
                </tr>
                ${data.utrReference ? `<tr><th>Bank UTR Ref No</th><td>${data.utrReference}</td></tr>` : ""}
                ${userMobile ? `<tr><th>Registered Mobile</th><td>${userMobile}</td></tr>` : ""}
                ${userEmail ? `<tr><th>Registered Email</th><td>${userEmail}</td></tr>` : ""}
                ${(rewardAmount && Number(rewardAmount) > 0) ? `<tr><th>Bonus Reward Amount</th><td><strong style="color: #2e7d32;">+₹${Number(rewardAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td></tr>` : ""}
                ${(rewardGoldGrams && Number(rewardGoldGrams) > 0) ? `<tr><th>Bonus Reward ${metalName}</th><td><span class="${isSilverReceipt ? 'silver-badge' : 'gold-badge'}">+${Number(rewardGoldGrams).toFixed(3)} grams</span></td></tr>` : ""}
            </table>

            <!-- Investment Details Table -->
            ${inversement ? `
            <div class="table-section-heading">Savings Scheme & Account Details</div>
            <table class="details-table">
                <tr><th>Account Holder Name</th><td>${inversement.accountName}</td></tr>
                <tr><th>Account Number</th><td><strong>${inversement.accountNo}</strong></td></tr>
                <tr><th>Savings Scheme</th><td>${inversement.schemeName}</td></tr>
                <tr><th>Scheme Type</th><td><strong>${resolvedSchemeTypeName}</strong></td></tr>
                <tr><th>Payment Frequency</th><td>${inversement.paymentFrequencyName || "Monthly"}</td></tr>
                <tr><th>Joining Date</th><td>${formattedDate(inversement.joiningDate)}</td></tr>
                <tr><th>Payment Status</th><td><span style="color: #2e7d32; font-weight: bold;">${(inversement.paymentStatus && inversement.paymentStatus.toLowerCase() === 'charged') ? 'Paid' : (inversement.paymentStatus || 'Paid')}</span></td></tr>
                <tr><th>Maturity Date</th><td>${data.maturityDate || (inversement.end_date ? formattedDate(inversement.end_date) : 'N/A')}</td></tr>
                ${isWeightPlan && rate > 0 ? `<tr><th>Live ${metalName} Rate</th><td>₹${rate.toLocaleString('en-IN')}/gram</td></tr>` : ""}
                ${isWeightPlan && weight > 0 ? `<tr><th>${metalName} Weight Credited</th><td><span class="${isSilverReceipt ? 'silver-badge' : 'gold-badge'}">${weight.toFixed(3)} grams</span></td></tr>` : ""}
            </table>` : ""}
        </div>

        <!-- Footer -->
        <div class="footer">
            <div class="footer-thankyou">
                Thank you for choosing <strong>${theme.constants.customerName}</strong> for your ${isSilverReceipt ? 'silver' : 'gold'} savings journey.
                <br/>
                This receipt serves as official electronic proof of your transaction.
            </div>
            <div class="footer-flex">
                <div>
                    <strong>Issued On:</strong> ${new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}<br/>
                    <strong>Website:</strong> ${theme.constants.website}
                </div>
                <div class="signature-box">
                    <div class="signature-title">For ${theme.constants.customerName}</div>
                    <div style="font-size: 8.5px; color: #888; margin-top: 2px;">(Authorized Signatory)</div>
                </div>
            </div>
        </div>
    </div>
</body>
</html>
    `;
};
