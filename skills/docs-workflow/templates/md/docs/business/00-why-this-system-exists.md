<a id="biz-why-it-exists"></a>

## 00 — Why this system exists

A customer asks for a list of items and the company must turn that request into
an order someone can bill. Before the system, the request arrived by e-mail and
the rules lived in the head of whoever typed it into the billing tool: which
requests were acceptable, how an order got its number, when to say no. This
system puts those rules in code, so the same request gets the same answer
wherever it arrives from.

### Who takes part

* **Customer**: sends the order, gets an acceptance or a rejection with the
  reason.
* **Operator**: reads the rejection reason when a customer asks; the limits
  belong to the deployed code, not to an operator setting.
* **Billing**: reads accepted orders; it never sees a rejected one.

### Concepts

| Name in the code | What it means for the people who use it |
|---|---|
| `OrderDraft` | The request as it arrived: the items, nothing checked yet. |
| `Order` | The accepted order. It has a number, and the number is what billing quotes. |
| Rejection reason | The one field a rejected request answers with, so the customer knows what to fix. |
| Open order | An order that is accepted and not yet closed, measured against the moment the query ran. |

### One order, start to finish

A bookshop sends three items. The request reaches the order endpoint with the
items in hand. Because the request carries items, it is acceptable as a
draft,[^1] and the service takes it. The order limit for a single request is 50
items, and three is inside it, so the order is created with the next number,
which is the highest number in the store plus one.[^2] The timestamp on the
order comes from the clock the service was given: replaying the same request
under a fixed clock keeps that timestamp, while the number keeps following what
the store already holds.[^3] The bookshop gets the order back with its number
and the items.

The next day the same bookshop sends an empty basket, and the answer is `400`
with no body: an order with no items cannot be a valid order, so the system says
no before anything is written.[^4] Nothing is stored, so the order numbers do
not skip: the next accepted order still gets the number that follows the last
stored one.

A supplier sends 60 items in one request. The draft is acceptable — it has items
— so it reaches the service, which compares the count against the same limit of
50 and refuses it with the reason `too_many_items`, naming what the supplier has
to change.[^5] The supplier splits the order in two and both halves pass.

### Rules outside the example

The item limit is one constant in the service, so it is one change and it
applies to every caller.[^6] An unknown order id answers `404`: the service
looks the id up and the resource maps the missing case, so a caller never reads
an empty body and guesses.[^7]

### What the code does not do

There is no retry inside the system: a rejected request stays rejected until the
caller sends it again. The search `grep -rn "Retryable" sample-src` run at the
documentation root returns no match. Order numbers are consecutive by
construction, which is a decision with a consequence for reporting: see ADR 0001
in `adr/README.md`.

### Frequently asked questions

*Can an order be accepted with no items?* No, and the answer comes before the
service runs, so nothing is written first.[^8]

*Why does a rejection have a reason and a `400` not have one?* A `400` means the
request could not be an order at all. A rejection means the order was well formed
and broke a rule, and the rule is the useful part.

### Glossary

* **Draft**: the request before any rule was checked.
* **Accepted order**: an order with a number; the number is billing's reference.
* **Rejection**: a well-formed order that broke a rule, answered with the reason.
* **Open order**: an accepted order not yet closed as of the moment of the query.

[^1]: `{src}/api/OrderResource.java:26-28`
[^2]: `{src}/service/OrderService.java:10` defines the limit; `:24` and `:37-38` build the number from what is stored.
[^3]: `{src}/service/OrderService.java:12-18`, `:24`
[^4]: `{src}/api/OrderResource.java:26-28`
[^5]: `{src}/service/OrderService.java:21-22`, `{res}/orders-messages.properties:2`
[^6]: `{src}/service/OrderService.java:10`
[^7]: `{src}/service/OrderService.java:29-31`, `{src}/api/OrderResource.java:35-37`
[^8]: `{src}/api/OrderResource.java:26-29`
