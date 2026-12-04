<a id="dev-architecture"></a>

## 01 — Architecture

The order system has two classes that matter: the REST resource, which decides
what is acceptable, and the service, which decides what is allowed.
[Index](../INDEX.md) · Part I,
[why this system exists](../business/00-why-this-system-exists.md#biz-why-it-exists),
has the example this chapter takes apart.

### Who takes part

* **Operator**: reads the rejection reason. Changing a limit is a deployment,
  not an operator action: the table below names where the limit lives.
* **Developer**: adds a rule by adding a check in the service, never in the
  resource.

### Where each rule lives

| Rule | Where the code enforces it |
|---|---|
| An order with no items is rejected before anything is written. | The resource checks the draft and answers `400` before calling the service.[^1] |
| An order over the item limit is rejected with a reason. | The service compares the item count against its own constant and raises the rejection.[^2] |
| An unknown order id is `404`, never an empty body. | The service returns an `Optional` and the resource maps the empty case.[^3] |
| Order numbers increase by one with no gaps required. | The service reads the highest stored number and adds one.[^4] |

A create request, from the call to the row:

```mermaid
flowchart LR
  POST["POST /orders"] --> DRAFT{"draft has items?"}
  DRAFT -->|no| BAD["400 Bad Request"]
  DRAFT -->|yes| LIMIT{"items over 50?"}
  LIMIT -->|yes| REJ["rejection: too_many_items"]
  LIMIT -->|no| SAVE["number = max + 1, save"]
```

> [!TIP]
> A note on the two checks: the item-present check and the item-limit check
> live in different classes for one reason: the resource rejects a request that
> cannot be a valid order, and the service rejects an order that is well formed
> but outside the rules. The distinction is visible in the answer too — the
> first is a `400` with no body, the second is a rejection with the reason
> `too_many_items`.[^5]

### Rules outside the request path

The service also exposes the set of open orders, computed against the clock it
was given at construction, not against the current time read inside the
method.[^6] A chapter on scheduling belongs here once the batch exists; it does
not yet, and the search `grep -rn "@Scheduled" sample-src` from the
documentation root returns nothing.

### Frequently asked questions

*Can a rejected order be half-written?* No. The save happens after every check
in the service, and the resource answers before the service is called.[^7]

[^1]: `{src}/api/OrderResource.java:26-28`
[^2]: `{src}/service/OrderService.java:10` sets the limit; `:21-22` compares and raises
[^3]: `{src}/api/OrderResource.java:35-37`, `{src}/service/OrderService.java:29-31`
[^4]: `{src}/service/OrderService.java:37-38` — see ADR 0001 in `adr/README.md`
[^5]: `{src}/api/OrderResource.java:27` answers the status and `{src}/service/OrderService.java:22` carries the reason string. Each form of rejection is cited in its own file: the note changes file, so it repeats the path instead of using a short form.
[^6]: `{src}/service/OrderService.java:33-35`
[^7]: `{src}/api/OrderResource.java:26-29`, `{src}/service/OrderService.java:21-26`
