<a id="ops-environments"></a>

## 01 — Environments and configuration

The order system reads two things from outside the code: the store it writes to
and the clock it stamps orders with. This chapter says where each is set and
what to read first when an order is rejected. Other chapters link here for
addresses and values; hosts appear only in this part.

### What is set where

| Setting | Where it lives |
|---|---|
| Item limit per order | A constant in the service, so it changes with a deployment and not with an environment.[^1] |
| Rejection reasons shown to callers | The messages file inside the artifact.[^2] |
| Store connection and credentials | The environment file for each environment. Cite the variable name, never its value. |

### When an order is rejected, read this first

1. The answer itself: a bare `400` means the request could not be an order; a
   body with a reason means a rule refused it. The two come from different
   classes.[^3]
2. For a reason, the reason string and the rule it names, in that file's line
   range above.
3. For a bare `400`, the request shape: an empty item list is the only draft
   rejection the resource makes today, confirmed by searching the resource for
   `BAD_REQUEST` (`grep -rn BAD_REQUEST sample-src/main/java/com/example/orders/api`
   from the documentation root: one match).

### When the date looks wrong

Order timestamps come from the injected clock, so an order replayed under a
fixed clock keeps its stamp, and two environments can show different times for
the same code.[^4]

[^1]: `{src}/service/OrderService.java:10`
[^2]: `{res}/orders-messages.properties:1-2`
[^3]: `{src}/api/OrderResource.java:26-28`, `{src}/service/OrderService.java:21-22`
[^4]: `{src}/service/OrderService.java:15-17`, `:24`
