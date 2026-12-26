# ABOUT #

# RMS portal for RMS TecH Solutions.

**Github Link** - ***https://github.com/raihanislampolock/rms_tech_solutions.git***

# Technologies
 - [Node.js]
 - [Express.js]
 - [TypeScript]
 - [Postgres]
 - [PUG_template_engine]

## Installation :zap:

 **1. Clone this repo by running the following command :-**
 ```bash
  git clone https://github.com/raihanislampolock/rms_tech_solutions.git
 ```
 
 **2. Install all the required packages :-**
 ```bash
  npm install
 ```
 **3. Create a `config.json` file in the project root folder from config.dev.json**
   - `config.json` file contains all the environment variables required for running the project.

 **4. Start local development (the watch command copies static assets before starting):**
 ```bash
 npm run watch
 ```

  For a non-Docker production deployment, build first and then start the server:
  ```bash
  npm run build
  npm start
  ```

 The Dockerfile runs the build and includes the generated static assets in the production image.
 Open `http://your-domain:3005/` to access the application.

## Initial administrator

On every startup, the application ensures that the `super_admin` role exists and that employee ID `9000` exists and is assigned to that role. Existing accounts are reused. To create employee ID `9000` on a fresh database, set its initial password before starting the application; the password is never stored in the repository:

```powershell
$env:ADMIN_BOOTSTRAP_PASSWORD = "use-a-unique-strong-password"
$env:ADMIN_BOOTSTRAP_EMP_ID = "9000" # optional; defaults to 9000
$env:ADMIN_BOOTSTRAP_NAME = "System Administrator" # optional
$env:ADMIN_BOOTSTRAP_EMAIL = "admin@example.com" # optional
npm run serve
```

The login page's **Employee ID** field expects `9000` (not the generated `userId` or the login-page URL). To reset the password for an existing bootstrap account, set `ADMIN_BOOTSTRAP_PASSWORD` to the new password and set `ADMIN_BOOTSTRAP_RESET_EXISTING_PASSWORD=true` for one startup. Remove that reset flag before the next startup, or the password will be reset again. `ADMIN_BOOTSTRAP_EMP_ID` can be changed but must be no longer than 10 characters. The optional phone number defaults to `8800000000000`; set `ADMIN_BOOTSTRAP_PHONE` if a different number is needed.
 
## Contributor 🤝
 - [**Raihan Ul Islam**](https://github.com/raihanislampolock)

 ## Auto Generate Code Run this query

 CREATE SEQUENCE IF NOT EXISTS rms_ref_seq
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

## Serial-tracked inventory

Set each product's standard warranty in **RMS Items** (for example, `12 months manufacturer warranty`). Purchase receipts retain the warranty text with the received item line. Quotation lines copy the product default and allow a line-specific adjustment; challans and invoices retain that text as document-line snapshots. Warranty is included in purchase and customer PDFs. The existing quotation terms-and-conditions warranty remains available for general coverage terms.

RMS stock is recorded against physical serial numbers. Every new purchase line must include exactly one unique serial number per purchased unit. Saving a purchase receives those units into stock; a duplicate serial or a quantity/serial-count mismatch rejects the whole purchase.

Deliveries are committed through a challan. Each challan line must name the exact available serial numbers being delivered. A pending challan reserves those serials; changing it to **Delivered** reduces on-hand stock, while cancelling a pending challan releases them. These status changes and per-serial history are updated in one database transaction. Invoices linked to a delivered challan are attached to its serials without deducting inventory a second time. Returned delivered serials can be recorded at **Serial Tracking / Returns** and are restored to sellable stock with a return-history event.

Existing quantity-only balances are not eligible for delivery until they are reconciled. Use **Serial Tracking / Returns** to register the actual physical serials against their original purchase line; the reconciliation is limited by both the untagged on-hand balance and the unregistered purchase quantity, and does not change quantity totals. Use the same page to look up a serial's purchase, delivery, invoice, and return events.
