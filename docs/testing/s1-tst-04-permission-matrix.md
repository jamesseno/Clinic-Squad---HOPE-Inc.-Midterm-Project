# S1-TST-04 Permission Matrix

Related issue: #28

| Role | Customer | Product | Human Resources | Sales | Reports |
|---|---|---|---|---|---|
| Superadmin | All module and action rights | All module and action rights | All module and action rights | All module and action rights | All module and action rights |
| Admin | All three default rights; can manage standard User rights | All six default rights; can manage standard User rights | No automatic rights; per-user grants | No automatic rights; per-user grants | No automatic rights; per-user grants |
| User | Only granted `user_permission` rows | Only granted `user_permission` rows | Only granted `user_permission` rows | Only granted `user_permission` rows | Only granted `user_permission` rows |

## Action catalogue

- Customer: 3 rights
- Product: 6 rights
- Human Resources: 13 rights
- Sales: 11 rights (7 guide rights plus four Payment rights)
- Reports: 7 rights
- Total: 40 rights

## Negative checks

- Standard Users cannot call the rights management API.
- Admin accounts cannot manage Admin or Superadmin targets.
- Unknown right IDs are rejected.
- Server-side dashboard visibility matches the persisted grants.
- The UI hides modules and actions that are not in the effective permission set.

Run `npm.cmd run verify:rights` against an integration environment. The runner verifies all 40 catalogue actions, active grants, audit ADD/DELETE/RESTORE attribution, and role boundaries.
