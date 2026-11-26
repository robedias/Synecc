<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M13 Reports and compliance

Report library, scheduled delivery and exports so every dashboard can become a document for decisions.

*Phase P3 · Priority MVP*

## What you can do

- **Report library and exports** (Built): Overview > Reports. Choose the company in the top bar, then pick a report and a format (Excel, Word, CSV or HTML). On any table, the CSV and Excel buttons download the rows that match your filters; with rows selected, the bulk bar exports only those.
- **Scheduled reports** (Not started): Reports > Schedules.
- **Compliance reports** (Not started): Later.

## Where the data comes from

- **Email (SMTP)**: Scheduled reports by email.
- **Power BI**: Dataset export.

## Before you start

- Overview data (M12)
- Email channel (M14)

## Terms

Report templates, Scheduling, Evidence for audits, Compliance frameworks mapping.
<!-- GENERATED:END -->

## How-to

### Download a ready-made report

1. Choose the company in the top bar.
2. Open **Overview > Reports** (or press Ctrl+K and type "Reports").
3. On the report you want, click **Excel**, **Word**, **CSV** or **HTML**. The file downloads to your browser's download folder.

- **Excel** has a *Summary* sheet with the headline numbers and one sheet per table, with frozen headers and filters.
- **Word** is ready to send or attach to a change or audit record.
- **HTML** opens in any browser; use the browser's *Print > Save as PDF* when you need a PDF.
- **CSV** holds the report's main table, for other tools.
- **Managed data per company** covers every company you can see; all the other reports cover the company chosen in the top bar.

### Export any table

1. Open the table (for example **IPAM > Subnets** or **Alerts > Inbox**) and filter it as you need.
2. Click **CSV** or **Excel** above the table. The file holds the rows that match your filters and the visible columns.
3. To export only some rows, tick them; the bulk bar at the bottom shows **CSV** and **Excel** for the selection.

### Good to know

- Reports and exports contain only the companies and modules you are granted, exactly as the screens do.
- Values that start with `=`, `+`, `-` or `@` are always written as text, so a spreadsheet cannot run them as formulas.
- An export is limited to the rows the table has loaded (up to 100,000 rows and 60 columns per Excel file).