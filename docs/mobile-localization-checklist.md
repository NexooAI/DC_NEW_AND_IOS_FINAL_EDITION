# Mobile localization checklist

Languages: English, Tamil, Malayalam, Telugu and Hindi. API-provided content is outside the local-text audit. A page is complete only after its visible text, placeholders, alerts, dynamic labels and relevant states have been checked in all five languages. Code checks do not replace device verification.

Automated key coverage: all English leaf keys are present in Tamil, Malayalam, Telugu and Hindi (four checks passed). This does not verify translation quality, hard-coded text, interpolation or device layout.

| Page or flow | Code audit / fixes | Device verification |
| --- | --- | --- |
| Registration details | Local labels and validation messages updated; translation key existence checked | Pending |
| MPIN authentication | Labels, prompts and alerts partially updated | Pending |
| Login / OTP | Partial: identified local debug controls and alerts translated; remaining states and API messages require review. TypeScript passed. | Pending |
| Registration | Main local labels and alerts use translation keys; literal keys checked in five languages. Non-API error fallbacks use translated messages; remaining dynamic states require review. | Pending |
| Registration completion | Local labels, validation and fallback errors updated; keys checked in five languages | Pending |
| MPIN setup / forgot / reset / verify | Partial: identified setup storage and forgot-MPIN network errors translated. Other states and interpolation still require audit. | Pending |
| KYC / user details | Partial: user details branch and mobile validation messages translated; other KYC fields and states still need audit. | Pending |
| Intro | Local button labels use translator; referenced keys exist in all five languages. Slide content comes from the API. | Pending |
| Startup | Local status and promotional labels translated; keys checked in five languages, TypeScript passed. Existing fixed promotional claims require separate configuration review. | Pending |
| Home / dashboard | Pending | Pending |
| My Schemes / Scheme Details | Partial; hard-coded labels remain | Pending |
| Join Schemes / Quick Join | Pending | Pending |
| Gold advance / calculator | Pending | Pending |
| Payment details / gateway / success / failure | Pending | Pending |
| Payment history | Local copy, reference, credit, bonus and manual-payment labels updated; literal translation keys checked in five languages; TypeScript passed. Remaining dynamic states require audit. | Pending |
| Booking history | Pending | Pending |
| Bill payment | Partial: main tabs, labels, buttons, empty states, status, amounts, KYC prompt and several validation/receipt alerts translated. API-error handling, terms fallback and receipt templates still need review. TypeScript and locale-key checks passed. | Pending |
| Notifications | Partial; headings, dates and some buttons updated | Pending |
| Profile | Initial scan: literal translator keys exist in five languages; no direct JSX labels found by the basic scan. Dynamic states and fallback strings require further review. | Pending |
| Rate chart | Major local labels and fallback error translated; referenced literal keys checked in five languages, TypeScript passed. Dynamic formatting and remaining states require review. | Pending |
| Offers / products | Pending | Pending |
| Rewards / referral / gifts / lucky draw / old gold | Partial: identified English rewards and referral values translated in Malayalam, Telugu and Hindi; screens and dynamic states still require audit. | Pending |
| Stores / contact / about | Partial: store-map fallback messages translated; existing fixed company details and remaining states require review. TypeScript passed. | Pending |
| FAQ / tickets | Pending | Pending |
| Policies / privacy / terms | Pending | Pending |
| Shared components / alerts / errors | Pending | Pending |
| Payment, booking and bill receipts | Pending | Pending |

Existing local changes must be preserved. Do not push or deploy mobile changes without permission.
