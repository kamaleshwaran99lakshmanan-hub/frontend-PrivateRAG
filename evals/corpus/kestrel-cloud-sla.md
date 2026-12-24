# Kestrel Cloud Service Level Agreement

Version 4.1, effective 1 January 2025. This agreement covers the ingest API, the query API and the web console. It does not cover preview features or the public status page.

## 1. Plans

| Plan | Monthly uptime commitment | Data retention | Included gateways | Support channel |
|---|---|---|---|---|
| Starter | 99.5% | 30 days | 5 | Email |
| Business | 99.9% | 13 months | 50 | Email and chat |
| Enterprise | 99.95% | 36 months | Unlimited | Email, chat and phone |

A plan change takes effect at the start of the next billing month. When a customer moves to a plan with shorter retention, data older than the new limit is deleted 14 days after the change takes effect.

## 2. Measuring Uptime

Uptime is measured per calendar month from probes in three regions. A minute counts as downtime when at least two regions see an error rate above 5% on the ingest API or the query API. Web console outages alone do not count as downtime.

### 2.1 Exclusions

The following are not counted as downtime:

- Scheduled maintenance announced at least 72 hours ahead, up to 4 hours per month.
- Failures caused by the customer's own network, gateways or firewall rules.
- Suspension for non-payment or for a breach of the acceptable use policy.

Emergency security maintenance is counted as downtime even when it is announced.

## 3. Service Credits

Credits are a percentage of the monthly fee for the affected service.

| Monthly uptime | Business credit | Enterprise credit |
|---|---|---|
| Below commitment, at least 99.0% | 10% | 15% |
| Below 99.0%, at least 95.0% | 25% | 30% |
| Below 95.0% | 50% | 100% |

The Starter plan has an uptime commitment but no service credits.

A customer must request a credit within 30 days of the end of the affected month. Credits are applied to a future invoice and are never paid in cash. The total credit in any month cannot exceed that month's fee.

## 4. Support Response Times

| Severity | Definition | Business | Enterprise |
|---|---|---|---|
| S1 | Production telemetry is being lost | 4 hours | 30 minutes |
| S2 | A major feature is unusable with no workaround | 8 business hours | 2 hours |
| S3 | A minor fault or a question | 2 business days | 1 business day |

Enterprise S1 cover is available 24 hours a day, every day. Business S1 cover runs from 06:00 to 22:00 UTC on weekdays. Starter customers receive best-effort email replies with no committed response time.

## 5. Rate Limits

The query API allows 60 requests per minute on Starter, 600 on Business and 3,000 on Enterprise. Requests above the limit receive HTTP status 429 with a Retry-After header. The ingest API is not rate limited, but a single payload cannot exceed 256 KB.

## 6. Termination

Either party may end the agreement with 60 days' written notice. After termination the customer has 30 days to export data. All remaining data is then deleted within 45 days, including backups.
