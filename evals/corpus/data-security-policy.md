# Kestrel Data Security and Privacy Policy

Policy SEC-012, version 3.0, approved 6 January 2025. The policy is reviewed every 12 months. It applies to all employees, contractors and systems that handle customer data.

## 1. Data Classification

Customer data falls into three classes. Class A is telemetry, such as sensor readings. Class B is account data, such as names, email addresses and billing contacts. Class C is secrets, such as API keys and gateway credentials.

Class C data must never be written to logs, tickets or chat. If it is, the secret must be rotated within 24 hours of discovery.

## 2. Encryption

All customer data is encrypted at rest with AES-256. Class B and Class C data is also encrypted at the field level with a separate key per customer. Encryption keys are rotated every 90 days. Data in transit uses TLS 1.2 or later.

Enterprise customers may supply their own encryption key. If a customer revokes that key, the customer's data becomes unreadable within 15 minutes, and Kestrel cannot recover it.

## 3. Storage Locations

Customers choose a storage region when they create a workspace: Frankfurt, Virginia or Singapore. Telemetry never leaves the chosen region. Account data is always stored in Frankfurt, whichever region is chosen.

A workspace cannot be moved to another region. A customer who needs a different region must create a new workspace and export the data to it.

## 4. Backups

Backups of telemetry are taken every 6 hours and kept for 35 days. Account data is backed up every hour and kept for 90 days. Backups stay in the same region as the original data and are restored as a test once per quarter.

The recovery point objective is 6 hours for telemetry and 1 hour for account data. The recovery time objective is 8 hours for both.

## 5. Employee Access

Employees have no standing access to customer data. Access is granted per support ticket for at most 8 hours and must be approved by a manager outside the requester's team. Every access is logged, and the logs are kept for 24 months.

Contractors may handle Class A data only. Hardware security keys are mandatory for all production access, and one-time codes sent by SMS are not accepted.

## 6. Deletion Requests

A customer can ask for account data to be deleted at any time. The request is completed within 30 days in live systems. Copies in backups expire under the normal backup schedule, so the last copy of deleted account data can persist for up to 90 days after it is removed from live systems.

## 7. Breach Notification

Affected customers are told within 48 hours after a breach of Class B or Class C data is confirmed. Supervisory authorities are told within 72 hours where the law requires it. Notices are sent to the security contact on the account, or to the billing contact if no security contact is set.
