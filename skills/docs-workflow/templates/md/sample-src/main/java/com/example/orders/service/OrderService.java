package com.example.orders.service;

import com.example.orders.api.OrderDraft;
import java.time.Clock;
import java.util.List;
import java.util.Optional;

public class OrderService {

    private static final int MAX_ITEMS_PER_ORDER = 50;

    private final OrderRepository repository;
    private final Clock clock;

    public OrderService(OrderRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    public Order create(OrderDraft draft) {
        if (draft.items.size() > MAX_ITEMS_PER_ORDER) {
            throw new OrderRejectedException("too_many_items");
        }
        Order order = new Order(nextNumber(), draft.items, clock.instant());
        repository.save(order);
        return order;
    }

    public Optional<Order> find(long id) {
        return repository.findById(id);
    }

    public List<Order> openOrders() {
        return repository.findOpen(clock.instant());
    }

    private long nextNumber() {
        return repository.maxNumber() + 1;
    }
}
