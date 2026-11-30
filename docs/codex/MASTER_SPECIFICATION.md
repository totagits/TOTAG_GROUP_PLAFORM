# TOTAG GROUP ENTERPRISE DIGITAL PLATFORM
## MASTER DEVELOPMENT, REHABILITATION, ARCHITECTURE AND IMPLEMENTATION MANDATE

**Project Owner:** TOTAG GROUP OF COMPANIES LTD  
**Technology Division:** TOTAG IT Services (TIS)  
**Project:** TOTAG GROUP Enterprise Digital Platform  
**Primary Domain:** https://totaggroup.com  
**Technology Domain:** https://totag.network  
**Existing Repository:** https://github.com/totagits/TOTAG_GROUP_PLAFORM  
**Project Location:** Republic of Liberia  
**Document Classification:** Enterprise Development Specification  
**Assignment:** Comprehensive assessment, rehabilitation, modernization, development, integration, testing and enterprise transformation.

---

# PART I — DEVELOPER MANDATE

## 1. Your assigned role

You are appointed as the Lead Enterprise Software Architect, Full-Stack Developer, Cybersecurity Engineer, Database Architect, DevOps Engineer, Business Systems Analyst, UI/UX Designer and Quality Assurance Engineer for TOTAG GROUP OF COMPANIES LTD.

Your assignment is to transform the existing TOTAGGROUP.COM platform into a secure, scalable, commercially viable, integrated enterprise digital ecosystem.

You are not being assigned merely to:

- Redesign a corporate website.
- Correct isolated programming errors.
- Build attractive dashboards using demonstration data.
- Create disconnected business applications.
- Generate software prototypes.
- Replace functioning business features without justification.
- Produce documentation without implementing functional software.

You are being assigned to deliver a genuine enterprise operating platform capable of supporting real corporate operations, multiple subsidiaries, institutional customers and future commercial expansion.

The final solution must be maintainable by professional software developers and must not depend exclusively on the AI agent that developed it.

## 2. Fundamental project objectives

The completed platform shall serve simultaneously as:

1. The official public-facing website of TOTAG GROUP OF COMPANIES LTD.
2. The protected internal corporate enterprise resource planning system.
3. The centralized corporate management and executive oversight system.
4. The independent operational management system for each subsidiary.
5. The commercial software and SaaS management platform of TOTAG IT Services.
6. The digital customer engagement and service-delivery platform.
7. The centralized monitoring and administrative gateway for independently deployed institutional software products.
8. A scalable foundation for future subsidiaries, products, partnerships and geographical expansion.

The platform must combine a professional public corporate website with a comprehensive credential-protected enterprise management system operating beneath the public interface.

The enterprise system must not be openly advertised through unnecessary public-facing administrative login links. However, concealed navigation must never be treated as a substitute for authentication, authorization or server-side security.

---

# PART II — EXISTING PLATFORM AND PROBLEM STATEMENT

## 3. Existing technical environment

The existing project environment includes:

- GitHub repository: `totagits/TOTAG_GROUP_PLAFORM`.
- Local development environment: Windows and PowerShell.
- React and TypeScript frontend.
- Vite frontend build system.
- Node.js and Express backend.
- PostgreSQL database.
- Drizzle ORM.
- JWT-based authentication.
- bcrypt password hashing in portions of the application.
- Docker containerization.
- Coolify deployment management.
- Hostinger VPS hosting.
- Nginx reverse proxy and SSL/TLS.
- GitHub-based version control and deployment workflows.
- Stripe and mobile-money integration components.
- Zoho SMTP email integration.
- Multiple corporate and subsidiary management modules.

A previously established local development baseline is:

- Branch: `harness/development`.
- Original commit: `4ea1b18`.
- Node.js 24 selected as the proposed standardized runtime.
- Vite 5.4.19.
- TypeScript 5.6.3.
- esbuild 0.25.0 at the root dependency level.
- PostgreSQL 16 used for isolated recovery testing.

These versions represent the known engineering baseline, not a requirement to retain outdated dependencies indefinitely.

Independently verify the repository, existing architecture, dependencies, application functionality and deployment configuration before making architectural decisions.

## 4. Known weaknesses requiring investigation and remediation

The following weaknesses were identified in earlier engineering assessments and implementation reports.

They must be independently confirmed against the selected repository baseline. Some may already have been corrected in a separate development branch.

### 4.1 Security weaknesses

- Hardcoded database connection strings.
- Hardcoded JWT and session secrets.
- Embedded payment-provider credentials or fallback values.
- Hardcoded administrative authentication credentials.
- Universal worker passwords and PINs.
- Authentication bypasses in server and client code.
- Plaintext password storage and comparison.
- Development password-reset endpoints.
- Unprotected or inadequately protected API endpoints.
- Insecure direct object references.
- Inadequate credential-change authorization.
- Insufficient password-reset security.
- Missing or inconsistent session revocation.
- Weak separation between authentication token purposes.
- Multiple independent JWT authentication systems.
- Missing or inconsistent token issuer and audience validation.
- Excessive trust in client-side identity and authorization data.
- Insecure use of browser localStorage for authentication.
- Potential exposure of credentials through application logs.
- Development seed accounts that could be created in production.
- Insufficient authentication rate limiting.
- Inadequate account lockout and abuse prevention.
- Incomplete security-event monitoring.

### 4.2 Tenant isolation and authorization weaknesses

- Inadequate separation of subsidiary data.
- Missing tenant filters in database queries.
- Database writes that do not consistently enforce tenant ownership.
- Cross-subsidiary data-access risks.
- Inconsistent role-based access-control enforcement.
- Executive override functionality without sufficiently comprehensive governance controls.
- Client-side access decisions that may not be independently enforced by the backend.
- Inadequate delegated-access validation.
- Missing authorization on legacy API routes.
- Insufficient object-level and record-level access control.

### 4.3 Financial and payment weaknesses

- Simulated payment-success responses.
- Payment flows that may incorrectly report success when provider credentials are unavailable.
- Incomplete transaction verification.
- Inadequate payment-webhook security.
- Potential duplicate transaction processing.
- Insufficient reconciliation between invoices, receipts and payments.
- Inadequately integrated corporate and subsidiary financial controls.

### 4.4 Database and persistence weaknesses

- Runtime database schema creation.
- Inconsistent use of controlled database migrations.
- In-memory operational records that may disappear following restart.
- In-memory worker authentication registries.
- Potential use of temporary storage for critical business transactions.
- Incomplete relational integrity.
- Insufficient database access restrictions.
- Inadequate backup and recovery automation.
- Incomplete data-retention and archival policies.

### 4.5 Logging and communication weaknesses

- Console-only audit logging.
- Incomplete permanent audit trails.
- Sensitive information potentially included in logs.
- Email operations that may inaccurately reflect delivery status.
- Missing reliable message-delivery tracking.
- Insufficient distinction between pending, sent, delivered, disabled and failed communication states.
- Inadequate notification retry and recovery mechanisms.

### 4.6 Engineering and infrastructure weaknesses

- Inconsistent Node.js versions across development, Docker, CI and deployment scripts.
- Manifest and dependency lockfile inconsistencies.
- Inadequate automated regression testing.
- Inadequate automated security testing.
- Inadequate secret scanning and secret-management practices.
- CI workflows that may conceal failures.
- Windows build-environment permission problems.
- Incomplete dependency installation and native-module verification.
- Potentially exposed database and Redis ports.
- Inadequate development, staging and production separation.
- Incomplete infrastructure health monitoring.
- Inadequate deployment rollback controls.

### 4.7 Performance and user-experience weaknesses

Investigate and address:

- Excessively large frontend JavaScript bundles.
- Limited route-level code splitting.
- Inefficient asset loading.
- Unoptimized images.
- Inconsistent interfaces across business divisions.
- Inconsistent dashboard layouts.
- Poor usability on lower-powered mobile devices.
- Excessive dependency on uninterrupted internet connectivity.
- Inadequate support for low-bandwidth environments.
- Missing or inconsistent progressive web application capabilities.
- Non-functional or partially implemented navigation and workflows.

An independently observed historical frontend build produced a main JavaScript bundle of approximately 3.9 MB before compression and approximately 802 KB after gzip compression. Treat this as a performance improvement opportunity.

### 4.8 Historical engineering baseline

Earlier verification established approximately:

- 24 failing static security checks.
- 72 secret-scanner findings, including possible credentials, configuration placeholders and test fixtures.
- 294 TypeScript diagnostics.
- 10 functional regression checks.

Subsequent remediation reports through WP-04 indicated:

- 11 of 24 static security checks passing.
- 13 remaining static security failures.
- Approximately 57 secret-scanner matches.
- 293 TypeScript diagnostics.
- Successful isolated Linux application builds.
- Successful synthetic PostgreSQL backup and restoration.
- Successful earlier functional and behavioral regression suites.

These are historical reference measurements only.

Do not confuse a passing baseline-enforcement command with a vulnerability-free application.

Do not claim that all defects have been corrected simply because the build succeeds.

Do not automatically classify scanner findings as harmless without inspecting and documenting their actual nature.

---

# PART III — TARGET ENTERPRISE ARCHITECTURE

## 5. Architectural design principles

The platform shall adopt a modular, API-driven, security-first architecture.

The preferred initial approach is a well-structured modular monolith, with independently defined business domains and shared platform services.

Introduce independently deployed services only where operational requirements, workload isolation or scalability justify them.

Do not introduce unnecessary microservices, Kubernetes or excessive infrastructure complexity merely to present the appearance of enterprise architecture.

The architecture must support:

- Clear separation of frontend, backend and data layers.
- Modular business domains.
- Centralized authentication.
- Server-enforced authorization.
- Multi-company and multi-tenant operation.
- Independently deployable institutional solutions.
- Shared platform services.
- Controlled application programming interfaces.
- Event-driven processing where beneficial.
- Reliable asynchronous task processing.
- Horizontal scalability where justified.
- Database integrity.
- Auditable business transactions.
- Automated testing.
- Infrastructure portability.
- Vendor independence where practical.

## 6. Required architectural layers

### Layer 1 — Public digital experience

Corporate website, subsidiary websites, product catalog, customer-facing services, public information and inquiry management.

### Layer 2 — Identity and access

Authentication, MFA, session management, account recovery, authorization, delegation and identity lifecycle management.

### Layer 3 — Enterprise administration

Corporate administration, executive management, financial management, HRMIS, procurement, assets, inventory, project management and governance.

### Layer 4 — Subsidiary operations

Independent business workspaces, specialized business modules and subsidiary-specific workflows.

### Layer 5 — Commercial software management

Customer onboarding, SaaS products, licenses, subscriptions, support, deployment management and institutional platform monitoring.

### Layer 6 — Shared services

Notifications, documents, reporting, audit, workflow management, payments, integration services and background jobs.

### Layer 7 — Data management

PostgreSQL, controlled migrations, data integrity, object storage, caching, backup and recovery.

### Layer 8 — Infrastructure and security

Docker, Coolify, reverse proxy, TLS, CI/CD, monitoring, secrets management and environment isolation.

---

# PART IV — CORPORATE WEBSITE

## 7. Public-facing website requirements

Develop a modern, professional corporate website representing TOTAG GROUP OF COMPANIES LTD and all subsidiaries.

The website shall include:

- Corporate homepage.
- About TOTAG Group.
- Corporate history.
- Mission, vision and values.
- Executive leadership.
- Corporate governance.
- Subsidiary profiles.
- Services and solutions.
- Software product portfolio.
- Completed projects.
- Client and institutional partnerships.
- Corporate news and announcements.
- Careers and recruitment.
- Contact and inquiry management.
- Request-for-quotation functionality.
- Customer support.
- Privacy policy.
- Terms and conditions.
- Relevant corporate compliance information.

All public content must be manageable through an authorized content-management workspace.

Provide appropriate SEO metadata, sitemap generation, accessible page structures, social-sharing metadata and responsive navigation.

Preserve verified existing corporate content, logos, photographs and institutional information.

Do not invent awards, partnerships, financial achievements, certifications, staff biographies or client testimonials.

---

# PART V — CORPORATE ENTERPRISE RESOURCE PLANNING

## 8. Corporate executive management

Develop a centralized executive management workspace for the CEO, Deputy CEO and other authorized corporate officers.

The workspace shall provide:

- Group-wide performance overview.
- Subsidiary revenue and expenditure.
- Profitability analysis.
- Cash-flow monitoring.
- Outstanding customer invoices.
- Accounts payable and receivable.
- Procurement commitments.
- Budget utilization.
- Workforce statistics.
- Operational performance indicators.
- Contract and project status.
- Business development pipeline.
- Approval requests.
- Compliance alerts.
- Corporate risks.
- Audit exceptions.
- Consolidated financial reporting.
- Strategic planning and objectives.

Dashboards must use real database-backed information.

Every meaningful dashboard metric should support appropriate drill-down into underlying records, subject to authorization.

## 9. Organizational and subsidiary management

Provide centralized management of:

- Parent company.
- Subsidiaries.
- Departments.
- Branches.
- Offices.
- Business units.
- Positions and job titles.
- Reporting structures.
- Cost centers.
- Profit centers.
- Corporate policies.
- Delegated authorities.

Authorized administrators shall be able to create new subsidiaries, organizational units, job positions, roles and permissions without requiring modifications to application source code.

Maintain effective dates and historical organizational records.

## 10. Human Resource Management Information System

Develop a comprehensive HRMIS supporting corporate and subsidiary operations.

Required modules:

- Workforce planning.
- Job requisitions.
- Recruitment and online applications.
- Candidate screening.
- Interview management.
- Employment offers.
- Employee onboarding.
- Employee profiles.
- Personnel files.
- Employment contracts.
- Attendance and timekeeping.
- Shift and roster management.
- Biometric attendance integration capability.
- Leave management.
- Overtime management.
- Payroll preparation.
- Employee compensation.
- Benefits and deductions.
- Performance management.
- Training and development.
- Disciplinary procedures.
- Grievance management.
- Employee transfers.
- Promotions.
- Separation and offboarding.
- Employee self-service.
- Manager self-service.
- HR reporting.

Payroll must support effective-dated and configurable Liberian statutory requirements, including applicable tax and social-security deductions.

Do not hardcode unverified statutory rates. Obtain management-approved, legally verified payroll parameters before operational use.

Provide payroll approval, period locking, payslips, reconciliation, bank-payment preparation and audit trails.

## 11. Financial Management Information System

Implement a real double-entry accounting foundation.

Required modules:

- Configurable chart of accounts.
- General ledger.
- Subsidiary ledgers.
- Accounts payable.
- Accounts receivable.
- Journals and journal approvals.
- Sales invoices.
- Credit notes.
- Debit notes.
- Payment vouchers.
- Receipt vouchers.
- Cash management.
- Bank-account management.
- Bank reconciliation.
- Treasury management.
- Budget preparation.
- Budget approval.
- Budgetary control.
- Financial commitments.
- Petty cash.
- Staff advances.
- Advance retirement.
- Expense claims.
- Tax configuration.
- Fixed-asset accounting.
- Depreciation.
- Cost accounting.
- Intercompany transactions.
- Consolidated financial statements.

Support USD and LRD transactions and configurable additional currencies.

Record transaction currency, exchange rate, functional currency and base-currency amounts.

Use PostgreSQL numeric fields or another justified fixed-precision approach for financial calculations.

Do not use ordinary floating-point arithmetic for authoritative monetary calculations.

Posted financial transactions must not be silently edited or deleted. Corrections shall use approved reversals, adjustments or credit transactions.

Required reports include:

- Trial balance.
- Income statement.
- Balance sheet.
- Cash-flow statement.
- Budget versus actual.
- Accounts receivable aging.
- Accounts payable aging.
- Revenue by subsidiary.
- Expenditure by department.
- Subsidiary profitability.
- Group consolidated financial reporting.

## 12. Procurement and supply-chain management

Develop an integrated procurement lifecycle covering:

- Annual procurement planning.
- Purchase requisitions.
- Budget availability checks.
- Approval workflows.
- Supplier registration.
- Supplier qualification.
- Requests for quotations.
- Invitations to bid.
- Requests for proposals.
- Bid submission.
- Bid evaluation.
- Comparative quotation analysis.
- Purchase orders.
- Contracts and framework agreements.
- Goods received notes.
- Inspection and acceptance.
- Supplier invoicing.
- Three-way matching.
- Payment authorization.
- Supplier performance evaluation.
- Contract expiration alerts.
- Procurement reporting.

Implement segregation of duties between requester, approver, procurement officer, receiving officer and finance officer.

Where sealed bidding is implemented, protect submissions against premature access and record authorized opening events.

## 13. Asset and inventory management

Required capabilities:

- Asset registration.
- Unique asset identifiers.
- Barcode and QR-code generation.
- Asset allocation.
- Custodian management.
- Asset transfers.
- Maintenance scheduling.
- Asset valuation.
- Depreciation.
- Asset verification.
- Asset disposal.
- Warehouse management.
- Stock receipts.
- Stock issues.
- Stock transfers.
- Stock adjustments.
- Stocktaking.
- Reorder levels.
- Batch and expiry tracking where applicable.
- Inventory valuation.
- Stock movement history.

All adjustments must be attributable to an authorized user and documented transaction.

## 14. Corporate project and contract management

Implement:

- Project initiation.
- Project budgets.
- Project milestones.
- Task assignments.
- Deliverables.
- Contract registers.
- Contract amendments.
- Project expenditure.
- Resource allocation.
- Project risks.
- Project documentation.
- Client acceptance.
- Billing milestones.
- Project profitability.
- Project completion and closeout.

## 15. Corporate records and document management

Provide a secure document management system supporting:

- Incoming correspondence.
- Outgoing correspondence.
- Corporate agreements.
- Memoranda of understanding.
- Contracts.
- Company registration documents.
- Tax-clearance certificates.
- Operational licenses.
- Policies and procedures.
- Staff documents.
- Procurement documents.
- Financial attachments.
- Board resolutions.
- Document versioning.
- Document approval.
- Confidential document classification.
- Document expiration reminders.
- Search and retrieval.
- Retention and archival.

Protect uploaded documents using tenant-aware authorization, validated file types, file-size controls, malware screening where feasible and private storage.

Avoid exposing confidential attachments through predictable public URLs.

## 16. Business development and customer relationship management

Implement:

- Customer and prospective customer records.
- Sales leads.
- Business opportunities.
- Requests for quotations.
- Expressions of interest.
- Tender opportunities.
- Proposal management.
- Sales pipeline.
- Contact history.
- Negotiations.
- Contract awards.
- Customer onboarding.
- Customer support.
- Follow-up reminders.
- Customer account management.
- Sales forecasting.

Integrate business development with project management, quotations, contracts, invoicing and financial reporting.

---

# PART VI — SUBSIDIARY OPERATIONAL SYSTEMS

## 17. TOTAG IT Services

Develop a technology business management workspace covering:

- Software product management.
- Customer and institutional profiles.
- Software development projects.
- Requirements management.
- Development work packages.
- Project milestones.
- Repository registration.
- Deployment-environment registration.
- Software licensing.
- Subscription management.
- Hosting-service management.
- Software implementation.
- Technical support.
- Incident management.
- Service-level agreements.
- Software maintenance agreements.
- Customer training.
- Release management.
- Service billing.
- Project profitability.
- Technical team management.
- Software asset inventory.

The system shall enable TOTAG IT Services to manage its software business commercially and operationally.

## 18. TOTAG FARM

Develop a comprehensive agricultural and agribusiness management platform.

Required modules:

- Farm profiles.
- Farm locations.
- Farm mapping.
- Land-parcel registration.
- Farm production planning.
- Farmer registration.
- Outgrower management.
- Field worker management.
- Field attendance.
- Crop planning.
- Crop production.
- Cocoa and coffee operations.
- Horticultural production.
- Nursery management.
- Seed and input management.
- Farm equipment.
- Agricultural inventory.
- Harvest records.
- Produce aggregation.
- Quality grading.
- Commodity purchasing.
- Processing operations.
- Storage management.
- Agricultural logistics.
- Buyer management.
- Produce sales.
- Farmer payments.
- Farm profitability.
- Production forecasting.
- Agroforestry and environmental safeguards.
- Commodity traceability.

Support offline-capable field operations where technically appropriate.

### Agribusiness incubation module

The platform should also support TOTAG FARM's proposed role as a forest-positive agribusiness incubator.

Provide configurable workflows for:

- Enterprise applications and selection.
- Farmer-group and SME profiles.
- Business incubation cohorts.
- Business readiness assessment.
- Enterprise development plans.
- Technical assistance.
- Mentorship.
- Access-to-finance preparation.
- Business performance tracking.
- Market-linkage management.
- Commercial aggregation services.
- Processing services.
- Environmental safeguards.
- Forest-positive compliance monitoring.
- Graduation and enterprise sustainability.

Support independent businesses selling directly to buyers, as well as approved TOTAG aggregation and trading arrangements.

Different commercial models must be configurable rather than assumed to apply to every farmer or enterprise.

## 19. TOTAG Catering

Develop a complete catering and hospitality management system.

Required modules:

- Customer inquiries.
- Event bookings.
- Event calendars.
- Guest-count management.
- Menu management.
- Meal packages.
- Pricing configuration.
- Quotations.
- Event contracts.
- Recipe management.
- Food costing.
- Ingredient requirements.
- Purchase requisitions.
- Catering inventory.
- Kitchen production planning.
- Staff scheduling.
- Equipment allocation.
- Transportation and logistics.
- Event execution checklists.
- Customer invoicing.
- Deposit and balance payments.
- Receipts.
- Customer feedback.
- Event profitability.
- Corporate catering framework agreements.

Support individual customers, corporate organizations, NGOs and government institutions.

Preserve legitimate existing catering workflows while improving their security and integration.

## 20. TOTAG General Merchants

Develop a complete trading and distribution management system.

Required modules:

- Product catalog.
- Product categories.
- Supplier management.
- Customer management.
- Sales quotations.
- Sales orders.
- Purchase orders.
- Warehouse management.
- Inventory management.
- Pricing.
- Sales invoices.
- Delivery notes.
- Goods received notes.
- Returns.
- Customer payments.
- Supplier payments.
- Logistics management.
- Tender and contract supply.
- Product profitability.
- Sales reporting.

Support both retail and institutional supply contracts.

Enable authorized users to generate professional quotations, invoices, delivery notes and receipts using approved TOTAG branding.

## 21. Future subsidiaries

The system must support additional subsidiaries without fundamental architectural reconstruction.

Provide configurable:

- Business division identity.
- Organizational hierarchy.
- Branding.
- Business modules.
- Roles and permissions.
- Financial cost centers.
- Approval workflows.
- Reporting requirements.

---

# PART VII — COMMERCIAL SAAS AND INSTITUTIONAL SOLUTIONS

## 22. Centralized SaaS management platform

TOTAG IT Services shall have a centralized console for managing commercial software products and institutional customer deployments.

Required product categories include:

### Education management systems

- Primary and secondary school ERP.
- College and university ERP.
- TVET institution management.
- Education management information systems.

### Healthcare management systems

- Hospital management information systems.
- Clinic management.
- Electronic medical record systems.
- Laboratory management.
- Pharmacy management.

### Government and institutional management systems

- Enterprise management information systems.
- HRMIS.
- Financial management systems.
- Procurement management.
- Asset management.
- Document and records management.
- Regulatory and administrative platforms.

### Private-sector management systems

- Corporate ERP.
- Agricultural management.
- Catering management.
- Inventory and distribution.
- Business administration.
- Customer relationship management.

## 23. Existing institutional solutions

The architecture should support integration or registration of existing and future platforms, including:

- Redeemer's International Academy.
- African Dream Academy.
- Harvest Intercontinental American University.
- J & J Memorial eHospital.
- Forestry Development Authority MIS.

These are separate institutional solutions and must not be indiscriminately merged into one database.

Determine the appropriate integration model for each product.

The core TOTAG platform should function as a management and service-delivery control plane without automatically collecting sensitive institutional records.

## 24. SaaS customer and deployment lifecycle

Implement:

- Customer registration.
- Institutional onboarding.
- Contract management.
- Product subscription.
- Software licensing.
- Feature entitlements.
- Configurable subscription plans.
- Trial management.
- Billing cycles.
- Renewal management.
- Usage measurement where appropriate.
- Deployment inventory.
- Domain registration.
- Environment management.
- Deployment version tracking.
- Software updates.
- Service health monitoring.
- Backup-status monitoring.
- Customer support.
- Incident reporting.
- Customer offboarding.
- Controlled data export.

Support:

- Monthly subscriptions.
- Annual subscriptions.
- One-time implementation fees.
- Hosting fees.
- Maintenance agreements.
- Training fees.
- Custom development fees.
- Enterprise licensing.

Licensing and billing enforcement must not create unsafe interruption of critical healthcare, education or government services. Define contractual grace periods and controlled access restrictions.

## 25. Institutional data protection

Support multiple deployment models:

1. Shared application and tenant-isolated database.
2. Shared application with separate customer databases.
3. Dedicated customer application and database.
4. Independent customer hosting with authorized management integration.

Select models according to customer size, contractual obligations, sensitivity and operational requirements.

Hospital patient data, student records, government records and financial information must remain within appropriately isolated customer environments.

The central SaaS console shall preferably collect service metadata, not confidential customer operational data.

TOTAG administrators must not automatically receive unrestricted access to customer records merely because TOTAG hosts or develops the software.

---

# PART VIII — CENTRALIZED IDENTITY AND ACCESS MANAGEMENT

## 26. Authentication architecture

Implement a centralized identity and authentication foundation.

Requirements:

- Secure username or email authentication.
- Secure password hashing.
- Multi-factor authentication.
- Secure password-reset mechanisms.
- Account verification.
- Session lifecycle management.
- Refresh-token rotation where applicable.
- Token revocation.
- Account suspension.
- Session expiration.
- Device and session visibility.
- Credential-change notifications.
- Rate limiting.
- Failed-login monitoring.
- Secure logout.

Prefer an established identity standard or a well-reviewed authentication implementation over unnecessary custom cryptography.

Where JWTs are used, enforce:

- Explicit algorithm allowlists.
- Signature validation.
- Issuer validation.
- Audience validation.
- Expiration.
- Not-before validation where applicable.
- Subject validation.
- Token-purpose separation.
- Tenant identity validation.
- Safe key rotation.
- Rejection of malformed or incomplete claims.

Never accept a password-reset token, customer token, worker credential or catering token as an unrelated corporate administrative token.

## 27. Password security

Requirements:

- Argon2id or appropriately configured bcrypt.
- No plaintext password storage.
- No universal passwords.
- No authentication fallback credentials.
- No production demonstration credentials.
- No credential disclosure in logs.
- Configurable secure password policies.
- Secure account provisioning.
- Single-use, expiring password-reset tokens.
- Hashed recovery-token storage where appropriate.
- Atomic recovery-token consumption.
- Session invalidation following sensitive credential changes.
- Protection against account enumeration.
- Abuse prevention.

Provide a separately approved migration or forced-reset plan for legacy plaintext accounts.

## 28. Role-based and attribute-based access control

Implement a server-enforced authorization model incorporating:

- User identity.
- Assigned role.
- Explicit permissions.
- Subsidiary membership.
- Department membership.
- Organizational position.
- Record ownership.
- Delegation.
- Approval authority.
- Tenant context.
- Relevant resource attributes.

Provide configurable roles such as:

- Platform Super Administrator.
- Group CEO.
- Deputy CEO.
- Corporate Executive.
- Subsidiary Managing Director.
- General Manager.
- Department Head.
- HR Manager.
- Finance Manager.
- Accountant.
- Procurement Officer.
- Inventory Manager.
- Project Manager.
- IT Administrator.
- Auditor.
- Customer Support Officer.
- Employee.
- Field Worker.
- Customer.
- Institutional Administrator.

Role names must not be treated as sufficient authorization by themselves.

Support granular actions such as view, create, edit, submit, approve, reject, post, reverse, export, administer and audit.

## 29. Executive and delegated access

Corporate executive access must support authorized group-wide oversight without creating uncontrolled security bypasses.

Provide:

- Time-limited delegation.
- Scope-limited delegation.
- Delegation approval.
- Delegation expiration.
- Delegation revocation.
- Emergency access procedures.
- Reason-for-access recording.
- Auditable privileged actions.
- Segregation of duties.

No user shall be able to grant themselves additional privileges.

## 30. Tenant isolation

Every tenant-owned resource must be protected by server-side tenant enforcement.

Requirements:

- Trusted tenant context derived from authenticated identity.
- Tenant-scoped reads.
- Tenant-scoped writes.
- Tenant-aware unique constraints.
- Tenant-aware background jobs.
- Tenant-aware file storage.
- Tenant-aware search.
- Tenant-aware caches.
- Tenant-aware exports and reporting.
- Cross-tenant authorization tests.

Consider PostgreSQL row-level security as an additional defense where appropriate.

Test explicitly that users from one subsidiary or institutional customer cannot access another tenant's records through manipulated identifiers or direct API requests.

---

# PART IX — SHARED ENTERPRISE SERVICES

## 31. Workflow and approval engine

Develop a reusable workflow engine supporting:

- Draft.
- Submitted.
- Under review.
- Approved.
- Rejected.
- Returned for correction.
- Completed.
- Cancelled.
- Archived.

Allow configurable approval chains based on:

- Transaction type.
- Financial value.
- Subsidiary.
- Department.
- Employee role.
- Management authority.
- Risk classification.

Support sequential and parallel approvals, delegation, escalation, comments and reminders.

Prevent unauthorized state changes and self-approval where segregation-of-duties rules prohibit them.

## 32. Notification and communication services

Implement centralized:

- In-application notifications.
- Email notifications.
- SMS integration capability.
- Push notifications.
- Workflow alerts.
- Approval reminders.
- Contract-renewal reminders.
- Subscription reminders.
- System alerts.

Use Zoho SMTP or another management-approved provider.

Provide accurate delivery states and retry handling.

Do not report successful delivery without provider confirmation appropriate to the claimed status.

Never log passwords, PINs, recovery tokens or confidential message contents.

## 33. Payment integration

Provide modular payment adapters supporting:

- MTN Mobile Money.
- Orange Money where commercially and technically available.
- Debit and credit card payments.
- Bank transfers.
- Cash payments.
- Other management-approved providers.

Stripe, Paystack or other card processors must only be implemented after confirming merchant eligibility, geographic availability and contractual suitability.

Requirements:

- Secure payment initiation.
- Verified transaction references.
- Signed webhook verification.
- Replay protection.
- Idempotency.
- Currency validation.
- Amount validation.
- Payment status verification.
- Refund handling.
- Failed-payment management.
- Settlement reconciliation.
- Duplicate-payment prevention.

Never simulate successful payments in production.

A missing provider configuration must cause the relevant payment service to become unavailable rather than return false success.

Avoid collecting or storing raw payment-card information.

## 34. Reporting and business intelligence

Provide:

- Operational dashboards.
- Configurable filters.
- Date-range reporting.
- Department reporting.
- Subsidiary reporting.
- Consolidated reporting.
- Financial reporting.
- Management performance reports.
- Scheduled reports.
- Authorized exports.
- Drill-down analysis.

Support PDF, CSV and Excel exports where appropriate.

Every sensitive export must be tenant-scoped, permission-controlled and auditable.

## 35. Audit and compliance

Implement permanent audit records for:

- Login attempts.
- Authentication events.
- Password changes.
- Role changes.
- Permission changes.
- Record creation.
- Sensitive record modification.
- Financial transactions.
- Approval decisions.
- Tenant changes.
- Delegation.
- Document access.
- Data exports.
- Administrative configuration.
- Security events.

Audit records must contain relevant actor, action, resource, tenant, timestamp, outcome and correlation identifiers.

Audit records must be append-oriented, access-controlled and protected against unauthorized alteration.

Do not include raw credentials or unnecessary sensitive payloads.

---

# PART X — TECHNICAL SPECIFICATIONS

## 36. Recommended technology stack

The following stack is the preferred starting architecture.

Any replacement must be justified through an architecture decision record addressing compatibility, security, maintainability, cost and migration risk.

| Layer | Preferred technology |
|---|---|
| Frontend | React and TypeScript |
| Build tooling | Vite |
| UI styling | Tailwind CSS or compatible design system |
| UI components | Accessible reusable component library |
| Client data management | TanStack Query or equivalent |
| Forms | React Hook Form or equivalent |
| Validation | Zod or equivalent |
| Backend | Node.js with TypeScript |
| API framework | Express with modular architecture, or justified alternative |
| API contracts | REST with OpenAPI documentation |
| Database | PostgreSQL |
| ORM | Drizzle ORM or justified equivalent |
| Database migrations | Version-controlled migration framework |
| Cache | Redis where justified |
| Background jobs | Redis-backed or database-backed durable job queue |
| Object storage | S3-compatible private storage, such as MinIO |
| Authentication | Standards-based centralized identity architecture |
| Password hashing | Argon2id or bcrypt |
| Testing | Vitest, Node test runner or suitable equivalents |
| API testing | Supertest or equivalent |
| Browser testing | Playwright |
| Containerization | Docker |
| Local orchestration | Docker Compose |
| Deployment | Coolify-compatible containers |
| Reverse proxy | Nginx or existing managed proxy |
| CI/CD | GitHub Actions |
| Monitoring | Structured logs, metrics and health checks |
| Observability | OpenTelemetry-compatible approach where justified |

Standardize on a supported Node.js LTS runtime.

Node 24 is the established candidate, subject to compatibility and security-patch verification.

Use supported PostgreSQL versions.

Do not perform uncontrolled major-version dependency upgrades.

## 37. Backend architecture

Organize the backend into clearly defined modules.

A recommended structure:

    server/
      core/
        auth/
        authorization/
        config/
        database/
        errors/
        logging/
        audit/
        security/
        validation/
      modules/
        corporate/
        organization/
        hr/
        payroll/
        finance/
        procurement/
        inventory/
        assets/
        projects/
        documents/
        crm/
        catering/
        agriculture/
        merchandising/
        it-services/
        saas/
      integrations/
        payments/
        email/
        sms/
        storage/
      jobs/
      migrations/
      tests/

This structure is illustrative.

The developer shall preserve existing functional capabilities and use incremental refactoring where safer than wholesale replacement.

Controllers must not contain excessive business logic.

Separate routing, validation, business services, data-access repositories and authorization.

## 38. Frontend architecture

Use feature-based organization with reusable components.

A recommended structure:

    client/
      src/
        app/
        components/
        layouts/
        features/
          public-website/
          authentication/
          executive/
          corporate/
          hr/
          finance/
          procurement/
          inventory/
          agriculture/
          catering/
          merchandising/
          it-services/
          saas/
        hooks/
        services/
        styles/
        types/
        utils/

Support route-level lazy loading, error boundaries, loading states, empty states, form validation, accessible dialogs and consistent error handling.

Do not use demonstration dashboard values as production business information.

## 39. Database architecture

Design normalized, integrity-protected schemas for:

- Organizations.
- Tenants.
- Subsidiaries.
- Departments.
- Users.
- Roles.
- Permissions.
- Memberships.
- Sessions.
- Delegations.
- Employees.
- Customers.
- Suppliers.
- Products.
- Contracts.
- Projects.
- Accounts.
- Journal entries.
- Journal lines.
- Invoices.
- Payments.
- Receipts.
- Procurement records.
- Inventory records.
- Assets.
- Documents.
- Audit events.
- Notifications.
- SaaS products.
- Subscriptions.
- Licenses.
- Deployments.
- Business-specific entities.

Use foreign keys, unique constraints, appropriate indexes, transactional operations and documented deletion policies.

Use globally unique identifiers where appropriate.

Provide created-at, updated-at and relevant actor references.

Store authoritative timestamps consistently, preferably in UTC, and display them in the appropriate business timezone.

Use the Africa/Monrovia timezone for applicable Liberian business operations.

Provide migrations with documented forward and recovery strategies.

Do not create production database tables implicitly during ordinary request handling.

## 40. API standards

Implement documented APIs with:

- Consistent resource naming.
- API versioning where appropriate.
- Request validation.
- Response validation where justified.
- Consistent error structures.
- Pagination.
- Filtering.
- Sorting.
- Authentication.
- Authorization.
- Tenant isolation.
- Rate limiting.
- Correlation IDs.
- Idempotency for sensitive operations.
- Safe upload controls.

Generate and maintain OpenAPI specifications.

Sensitive internal endpoints must not be exposed through public documentation without access controls.

## 41. Application configuration and secrets

Centralize environment configuration.

Provide validated environment variables for applicable services, including:

- Application environment.
- Application port.
- Public base URL.
- Database connection.
- Authentication keys.
- Session configuration.
- SMTP configuration.
- Payment integrations.
- Object storage.
- Cache configuration.
- Monitoring configuration.

Provide a sanitized environment template.

Never commit real environment files or confidential credentials.

The application must fail closed when mandatory security configuration is missing.

Optional integrations must report their unavailable state accurately.

Never use hardcoded production fallbacks.

## 42. Security engineering standards

Use applicable versions of:

- OWASP Application Security Verification Standard.
- OWASP Top 10.
- OWASP API Security Top 10.
- Secure software development lifecycle practices.
- Least-privilege principles.
- Defense-in-depth principles.

Target an appropriate OWASP ASVS Level 2 verification scope for the enterprise platform, with stronger controls for sensitive systems where justified.

Implement defenses against:

- SQL injection.
- Cross-site scripting.
- Cross-site request forgery.
- Broken access control.
- Insecure direct object references.
- Server-side request forgery.
- Credential stuffing.
- Malicious file uploads.
- Session fixation.
- Token substitution.
- Unauthorized redirects.
- Prototype pollution.
- Unsafe dependency usage.
- Data leakage.

Do not claim certification or standards compliance without supporting verification evidence.

## 43. User interface and design system

Develop a professional, distinctive TOTAG corporate design system.

Requirements:

- Consistent brand identity.
- Modern enterprise interface.
- Clear visual hierarchy.
- Professional typography.
- Responsive layouts.
- Accessible color contrast.
- Consistent icons.
- Sidebar-based ERP navigation.
- Role-aware navigation.
- Search functionality.
- Breadcrumbs.
- Standardized forms.
- Standardized tables.
- Status indicators.
- Contextual actions.
- Consistent notifications.
- Keyboard accessibility.

Use the official TOTAG logo and approved brand assets.

Do not automatically adopt a navy-blue, gold and white combination as the corporate design standard.

Propose alternative professional design systems consistent with the company's actual identity and obtain management approval.

Target WCAG 2.2 AA accessibility where applicable.

## 44. Progressive web applications and mobile functionality

Provide responsive web applications and PWA capabilities where suitable.

Potential workspaces include:

- Employee self-service.
- Executive dashboards.
- Field worker portal.
- Farm operations.
- Catering operations.
- Inventory operations.
- Customer portals.
- Institutional support portals.

Support:

- Installable PWA experience.
- Appropriate offline caching.
- Secure synchronization.
- Interrupted-upload recovery.
- Data-conflict handling.
- Mobile-friendly forms.
- Network-status indicators.

Do not cache confidential business, patient or institutional records indiscriminately on shared devices.

## 45. Performance requirements

Set measurable performance budgets.

Proposed initial targets:

- Public-page Largest Contentful Paint: 2.5 seconds or better under an agreed representative test profile.
- Interaction to Next Paint: 200 milliseconds or better.
- Cumulative Layout Shift: 0.1 or lower.
- Typical indexed API reads: p95 below 500 milliseconds under the agreed baseline workload.
- Route-level code splitting.
- Optimized image delivery.
- Lazy loading of nonessential resources.
- Efficient database queries.
- Pagination for large datasets.

Establish the actual workload and infrastructure capacity before approving performance service-level objectives.

Test specifically for Liberia's variable internet speeds and mobile-device constraints.

Do not merely increase warning thresholds to conceal performance problems.

---

# PART XI — INFRASTRUCTURE AND DEVOPS

## 46. Deployment architecture

The solution shall support deployment on the existing Hostinger VPS and Coolify environment.

Design for:

- Public application gateway.
- TLS termination.
- Application containers.
- Private PostgreSQL networking.
- Private Redis networking where used.
- Private object storage.
- Controlled background workers.
- Monitoring.
- Secure backup storage.

Do not expose database, cache or internal administration ports to the public internet unnecessarily.

Provide health, readiness and liveness checks appropriate to the deployment model.

## 47. Environment separation

Maintain independent:

- Local development environment.
- Automated testing environment.
- Staging environment.
- Production environment.

Each environment must have its own configuration and appropriately isolated data.

Never copy production credentials into development environments.

Use synthetic data for development and automated testing.

Any use of anonymized production-derived data requires management approval and appropriate safeguards.

## 48. GitHub and CI/CD

Implement controlled GitHub workflows.

Requirements:

- Protected production branches.
- Feature branches.
- Reviewable pull requests.
- Automated linting.
- Type checking.
- Unit testing.
- Integration testing.
- Behavioral security testing.
- Secret scanning.
- Dependency vulnerability scanning.
- Build verification.
- Container scanning where appropriate.
- Staging validation.
- Controlled production approval.
- Documented rollback.

No blanket continue-on-error for mandatory security checks.

Security jobs should remain independently executable even when application dependency installation fails where practical.

Never publish guessable credential fingerprints or sensitive recovery archives.

## 49. Backup and disaster recovery

Implement documented backup and recovery arrangements for:

- PostgreSQL databases.
- Uploaded documents.
- Object storage.
- Application configuration.
- Infrastructure configuration.
- Critical business records.

Requirements:

- Automated backup scheduling.
- Encryption.
- Protected retention.
- Offsite backup copies.
- Backup-integrity verification.
- Restoration exercises.
- Recovery procedures.
- Recovery reporting.

Proposed initial targets:

- Recovery Point Objective: four hours or better.
- Recovery Time Objective: four hours or better.

These targets require validation against infrastructure capacity, business criticality and management-approved budgets.

A backup shall not be considered reliable until restoration has been tested.

## 50. Monitoring and operational reliability

Implement:

- Application availability monitoring.
- API health monitoring.
- Database connectivity monitoring.
- Background-job monitoring.
- Error-rate monitoring.
- Resource utilization.
- Disk utilization.
- Backup-status monitoring.
- Certificate-expiration monitoring.
- Security-event monitoring.
- Alert escalation.

A proposed production availability target is 99.9%, subject to infrastructure, cost and operational support agreements.

Provide documented capacity planning for the existing VPS and future expansion.

---

# PART XII — ENGINEERING REHABILITATION PROGRAM

## 51. Mandatory initial security work packages

Before major business-module expansion, complete a controlled rehabilitation program equivalent to the following:

### WP-00 — Engineering baseline and QA foundation

- Repository assessment.
- Vulnerability inventory.
- Functional baseline.
- Static security checks.
- Secret scanning.
- Recovery checkpoints.
- Backup and restore verification.
- CI validation.
- Dependency consistency.
- Runtime standardization.

### WP-01 — Configuration and secret security

- Remove hardcoded production credentials.
- Centralize configuration.
- Validate mandatory environment variables.
- Protect production against demo account seeding.
- Eliminate unsafe service fallbacks.

### WP-02 — Authentication backdoor removal

- Remove hardcoded authentication bypasses.
- Remove universal credentials.
- Remove fallback worker PINs.
- Remove client-side authentication bypasses.
- Sanitize credential-related logs.

### WP-03 — Password security and account recovery

- Eliminate plaintext password authentication.
- Hash credentials securely.
- Protect credential-change endpoints.
- Remove insecure development reset endpoints.
- Implement or formally plan safe legacy-account transition.
- Implement secure recovery-token lifecycle.

### WP-04 — Centralized authentication foundation

- Standardize authentication contracts.
- Unify token validation.
- Enforce token issuer, audience and purpose.
- Separate user and service identities.
- Prevent token substitution.

### WP-05 — API authentication and endpoint protection

- Inventory every API route.
- Identify intentionally public endpoints.
- Protect all private endpoints.
- Apply centralized middleware.
- Validate object-level authorization.
- Test unauthorized access rejection.

### WP-06 — Tenant isolation and authorization

- Implement tenant-aware data access.
- Protect cross-company resources.
- Correct unauthorized database queries.
- Enforce delegated access.
- Test cross-tenant isolation.

### WP-07 — Session and advanced identity security

- Implement session revocation.
- Secure refresh tokens.
- Add MFA.
- Secure session storage.
- Implement rate limiting.
- Support key rotation.
- Invalidate sessions after sensitive account changes.

### WP-08 — Payment and communication integrity

- Remove simulated payment success.
- Implement verified payment state transitions.
- Secure webhooks.
- Correct communication-delivery states.
- Complete secure recovery communication workflows.

### WP-09 — Infrastructure and network security

- Protect internal services.
- Harden containers.
- Validate TLS configuration.
- Restrict unnecessary network exposure.
- Establish environment separation.

### WP-10 — Controlled database schema management

- Eliminate unsafe runtime schema creation.
- Establish reviewed migrations.
- Validate constraints.
- Document recovery procedures.

### WP-11 — Data persistence and operational integrity

- Replace inappropriate in-memory business storage.
- Persist critical operational records.
- Implement approved legacy-data migrations.
- Establish durable worker identity records.
- Validate transactional integrity.

### WP-12 — Audit, engineering debt and security closeout

- Complete permanent audit trails.
- Resolve outstanding security findings.
- Reconcile scanner findings safely.
- Address TypeScript diagnostics.
- Complete regression suites.
- Validate CI/CD.
- Establish release-readiness evidence.

These work-package definitions are the proposed comprehensive rehabilitation scope. Reconcile them against the existing approved project roadmap before changing established assignments.

Do not defer security-critical controls indefinitely merely because they are allocated to a later work package.

---

# PART XIII — ENTERPRISE DEVELOPMENT ROADMAP

## 52. Phase 1 — Assessment and rehabilitation

Deliver:

- Verified existing-system assessment.
- Architecture inventory.
- Security threat model.
- Risk register.
- Prioritized remediation plan.
- QA infrastructure.
- Working recovery checkpoints.
- Completed security rehabilitation packages.

## 53. Phase 2 — Shared enterprise foundation

Deliver:

- Centralized identity.
- Organizational management.
- Tenant architecture.
- Dynamic roles and permissions.
- Workflow engine.
- Audit service.
- Document service.
- Notification service.
- Shared reporting infrastructure.

## 54. Phase 3 — Corporate ERP implementation

Deliver integrated:

- HRMIS.
- Payroll.
- Financial management.
- Procurement.
- Assets.
- Inventory.
- Projects.
- Contracts.
- CRM.
- Corporate records.
- Executive management.

## 55. Phase 4 — Subsidiary operations

Complete and integrate:

- TOTAG IT Services.
- TOTAG FARM.
- TOTAG Catering.
- TOTAG General Merchants.
- Configurable future subsidiaries.

## 56. Phase 5 — Commercial SaaS platform

Deliver:

- Product catalog.
- Customer onboarding.
- Subscription management.
- Licensing.
- Deployment registration.
- Customer support.
- Service monitoring.
- Product lifecycle management.
- Centralized institutional management console.

## 57. Phase 6 — Digital experience modernization

Deliver:

- Corporate website modernization.
- Enterprise design system.
- Responsive workspaces.
- Mobile and PWA capabilities.
- Performance optimization.
- Accessibility.
- Customer experience improvements.

## 58. Phase 7 — Acceptance and commercial readiness

Deliver:

- Independent security assessment.
- Automated regression evidence.
- Staging deployment.
- User acceptance testing.
- Business process validation.
- Performance verification.
- Recovery verification.
- Operational documentation.
- Administrator training.
- Controlled production release plan.

Do not skip directly to production deployment.

---

# PART XIV — TESTING AND ACCEPTANCE

## 59. Automated testing requirements

Implement appropriate:

- Unit tests.
- Integration tests.
- API authorization tests.
- Behavioral security tests.
- Database integration tests.
- Tenant-isolation tests.
- Workflow tests.
- Financial transaction tests.
- Payment integration tests using sandbox providers.
- Browser end-to-end tests.
- Accessibility tests.
- Performance tests.
- Backup restoration tests.
- Deployment smoke tests.

Report separately:

- Passed.
- Failed.
- Blocked.
- Skipped.
- Not executed.

Never report authored but unexecuted tests as passing.

Static source assertions must be clearly distinguished from executed behavioral tests.

## 60. Mandatory business workflow demonstrations

The developer must demonstrate real database-backed workflows.

### Corporate workflow

Create an employee, assign an organizational position, grant appropriate permissions, process attendance and submit a leave request through approval.

### Financial workflow

Create an approved invoice, record a verified payment, issue a receipt, post balanced journal entries and render the resulting financial reports.

### Procurement workflow

Create a requisition, validate budget availability, approve procurement, generate a purchase order, receive goods, match the supplier invoice and authorize payment.

### Agriculture workflow

Register a farmer, record production, receive aggregated produce, document quality, create a purchase transaction and trace the produce through a subsequent sale.

### Catering workflow

Create an event inquiry, calculate a quotation, confirm an event, generate ingredient requirements, record costs, invoice the customer and calculate event profitability.

### Merchandising workflow

Receive inventory, create a sales order, issue a delivery note, generate an invoice, record payment and update inventory balances.

### SaaS workflow

Register an institution, assign a software product, establish a subscription, register an independent deployment, record service status and manage a customer support request.

### Security workflow

Attempt unauthorized access, cross-tenant record retrieval, invalid token use, privilege escalation and duplicate payment processing. Demonstrate that each unauthorized operation is rejected and appropriately recorded.

## 61. Acceptance requirements

Final acceptance shall require:

- Successful application build.
- Successful clean dependency installation.
- Zero unresolved TypeScript compilation errors unless a specific temporary exception has been authorized.
- No unresolved critical or high-risk security vulnerabilities without formal risk acceptance.
- No undocumented secret findings.
- No authentication bypasses.
- Verified tenant isolation.
- Verified authorization controls.
- Verified accounting integrity.
- Verified payment integrity.
- Successful regression tests.
- Successful agreed critical end-to-end workflows.
- Successful database recovery exercise.
- Approved operational documentation.
- Approved staging user acceptance testing.
- Demonstrated rollback capability.

Proposed automated test coverage targets:

- At least 80% coverage for critical business and security service modules.
- Explicit positive and negative tests for every critical authentication, authorization, tenant-isolation and financial-integrity requirement.

Coverage percentages are supplementary. They shall not replace meaningful business and security verification.

---

# PART XV — MANAGEMENT AND ENGINEERING GOVERNANCE

## 62. Authority and limitations

The developer is authorized only to perform work within an approved development environment and approved assignment scope.

Without separate written management authorization, do not:

- Access production systems.
- Access production databases.
- Access confidential customer records.
- Rotate production credentials.
- Execute production migrations.
- Delete existing business information.
- Modify DNS.
- Alter production hosting.
- Push changes to protected branches.
- Deploy to production.
- Publish confidential archives.
- Make irreversible infrastructure changes.

## 63. Development checkpoint requirements

Before every major implementation package:

- Establish a recoverable checkpoint.
- Record the current branch and commit.
- Capture tracked and relevant untracked changes.
- Validate checkpoint contents.
- Calculate integrity hashes.
- Protect confidential recovery materials.
- Document restoration instructions.

Do not rely on a Git tag alone when important implementation files remain untracked.

Use isolated test environments and read-only dependency volumes where appropriate.

## 64. Management approval gates

After completing each approved work package:

1. Stop.
2. Provide an implementation report.
3. Provide the modified-file inventory.
4. Explain the implementation.
5. Provide executed test results.
6. Identify known defects and limitations.
7. Provide exact independent verification commands.
8. Provide recovery information.
9. Identify dependencies for subsequent packages.
10. Request management acceptance before beginning the next package.

Do not proceed automatically into unrelated work.

## 65. Prohibited development practices

Do not:

- Conceal failed tests.
- Fabricate verification evidence.
- Present mock functionality as completed production functionality.
- Silently disable security checks.
- Introduce broad scanner exclusions to conceal findings.
- Fabricate customer information.
- Introduce real credentials into test fixtures.
- Replace working business modules without justification.
- Perform uncontrolled dependency upgrades.
- Make undocumented database changes.
- Implement frontend-only financial or authorization controls.
- Use static dashboard figures to represent operational data.
- Report payment success without verification.
- Introduce unnecessary infrastructure complexity.
- Depend on proprietary AI-agent runtime services for ordinary platform operation.

---

# PART XVI — REQUIRED PROJECT DELIVERABLES

## 66. Source-code deliverables

Provide:

- Complete frontend source code.
- Complete backend source code.
- Database schemas.
- Version-controlled migrations.
- Secure configuration templates.
- Automated test suites.
- Docker configuration.
- CI/CD workflows.
- Deployment instructions.
- Recovery scripts where appropriate.
- Integration adapters.
- Administrative utilities.

## 67. Documentation deliverables

Provide:

- Existing-system assessment.
- Enterprise architecture document.
- System requirements specification.
- Software design specification.
- Business process diagrams.
- Database entity-relationship diagrams.
- API documentation.
- Authentication and authorization documentation.
- Threat model.
- Vulnerability register.
- Data-classification policy.
- Dependency inventory.
- Software bill of materials.
- Architecture decision records.
- Deployment runbook.
- Backup and recovery runbook.
- Testing strategy.
- Test evidence.
- User acceptance criteria.
- Administrator manuals.
- End-user guides.
- Operational support procedures.
- Product commercialization plan.

## 68. Comparison and transparency requirements

Because TOTAG management may compare your implementation with implementations produced by other developer agents, provide evidence that supports objective evaluation.

Your final report must contain:

- Original baseline measurements.
- Final measurements.
- Implemented functionality.
- Unimplemented functionality.
- Test results.
- Security results.
- Performance measurements.
- Architectural decisions.
- Database design.
- Dependency changes.
- Implementation trade-offs.
- Infrastructure requirements.
- Estimated operating costs.
- Maintainability assessment.
- Migration requirements.
- Deployment readiness.
- Remaining risks.

Clearly distinguish implemented features from proposed features.

Do not claim superiority over another implementation without comparable evidence.

---

# PART XVII — INITIAL EXECUTION INSTRUCTIONS

## 69. Your first assignment

Begin with a read-only assessment of the designated repository baseline.

Do not immediately rewrite the application.

First deliver:

1. An executive assessment of the current platform.
2. A complete functional inventory.
3. A technical architecture inventory.
4. A dependency and infrastructure inventory.
5. A security and privacy assessment.
6. A comparison between the existing platform and this specification.
7. A business-module gap analysis.
8. A prioritized vulnerability register.
9. A proposed target architecture.
10. A proposed database architecture.
11. A proposed identity and authorization architecture.
12. A proposed enterprise UI/UX design direction.
13. A detailed implementation roadmap.
14. Work packages with scope and acceptance criteria.
15. A testing and independent verification strategy.
16. A migration and data-preservation strategy.
17. A deployment and rollback strategy.
18. A proposed resource and infrastructure plan.
19. A risk assessment.
20. A list of assumptions requiring management approval.

Identify which existing components should be:

- Retained.
- Refactored.
- Replaced.
- Integrated.
- Newly developed.
- Retired.

Avoid unnecessarily rebuilding components that are already functional and suitable.

## 70. Final project vision

The completed TOTAG GROUP Enterprise Digital Platform shall become the digital operational headquarters of TOTAG GROUP OF COMPANIES LTD and the commercial technology management backbone of TOTAG IT Services.

It shall provide integrated corporate governance, independent subsidiary management, secure institutional service delivery, reliable financial administration and scalable commercial software management.

The platform must be demonstrably functional, secure, maintainable, auditable and commercially viable.

Success will be measured by verified business workflows, security controls, operational reliability, maintainability and user experience — not merely by the number of files created, lines of code written or visual attractiveness of dashboards.

Treat this document as the master project specification.

Management retains final authority over architecture decisions, business requirements, implementation scope, release authorization and commercial deployment.

**Proceed with the initial assessment only. Submit your findings and proposed implementation strategy for management approval before undertaking major implementation.**

**END OF MASTER DEVELOPMENT PROMPT**
