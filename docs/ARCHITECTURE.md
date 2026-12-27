# Architecture

## Structure

| Folder | Purpose |
| --- | --- |
| `app/[locale]/` | Pages, one folder per address |
| `app/osnote/` | Os' Note privacy and support pages in eight languages |
| `app/api/inquiries/` | The only server endpoint: receives the three forms |
| `content/` | All texts and prices |
| `src/components/`, `src/globals.css` | Shared components and the single design system |
| `src/inquiry/` | Form definitions, used by both browser and server |
| `src/server/` | Email, inquiry handling, interfaces for future systems |
| `public/atlas/` | Instrument Atlas demonstration, built by `scripts/build-atlas.py` |

`proxy.ts` adds the language to addresses without one. `next.config.ts` holds the security headers and the redirects from the previous website.

## How an inquiry is handled

1. The browser and then the server validate the form with `src/inquiry/schema.ts`.
2. The server checks origin, size, file content and a hidden field, and limits repeated submissions to five per ten minutes per address.
3. It creates a reference such as `CL-20261227-7ZDFPZ` and emails the inquiry to `INQUIRY_TO`, with a JSON copy for later CRM import.
4. It emails a confirmation to the applicant. If step 3 fails, the applicant sees an error instead of a confirmation.

The submission limit is kept in memory per server instance. Add a Vercel Firewall rule for a stricter limit.

## Systems planned but not built

`src/server/integrations.ts` contains their interfaces. No page pretends they exist: the website marks them as in preparation.

| System | Where it attaches |
| --- | --- |
| CRM | Another `InquirySink` in the `sinks` list of `src/server/inquiries.ts` |
| CMS | Replace `read` in `src/lib/content.ts` |
| Customer, enterprise and member accounts | `Identity`, with new routes such as `app/[locale]/portal` |
| Experiments, quotations, scheduling | `ExperimentManagement`, starting from a stored inquiry |
| Live Instrument Atlas | `InstrumentAtlasSource`. Every value states whether it is verified, estimated or demonstration data |
| Laboratory data | `LaboratoryData`. Files are released only after quality control |
| Payment | `PaymentGateway`. Amounts are calculated on the server from `pricing.yaml` |
| API and MCP access | A separate service. Actions in `HumanApprovalRequired` always wait for a person |
| Member health data | `MemberHealth`, in a store separate from this website |
