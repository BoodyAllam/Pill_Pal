/**
 * GoF Behavioral Pattern: Observer
 * Decouples entity lifecycle state changes (Listing, Request, Handover, User, Partner)
 * from cross-cutting reactions (Notifications, Audit tracking, Dashboard KPI counters).
 */
export class StatusSubject {
  constructor() {
    this._observers = new Set();
  }

  attach(observer) {
    this._observers.add(observer);
    return () => this._observers.delete(observer);
  }

  detach(observer) {
    this._observers.delete(observer);
  }

  async notifyObservers(event) {
    for (const observer of this._observers) {
      await observer.update(event);
    }
  }
}

export class DashboardMetricsObserver {
  constructor() {
    this.transitions = [];
    this.countsByType = {};
  }

  async update(event) {
    const key = `${event.entityType}:${event.toStatus}`;
    this.countsByType[key] = (this.countsByType[key] ?? 0) + 1;
    this.transitions.push({
      entityType: event.entityType,
      entityId: event.entityId,
      fromStatus: event.fromStatus ?? null,
      toStatus: event.toStatus,
      at: event.at ?? new Date().toISOString(),
    });
    if (this.transitions.length > 250) this.transitions.shift();
  }

  snapshot() {
    return {
      countsByType: { ...this.countsByType },
      recentTransitions: this.transitions.slice(-20).reverse(),
    };
  }
}

export class NotificationObserver {
  async update(event) {
    if (typeof event.notifyFn === 'function') {
      await event.notifyFn(event);
    }
  }
}

export class AuditLogObserver {
  async update(event) {
    if (typeof event.auditFn === 'function') {
      await event.auditFn(event);
    }
  }
}

export class StatusEventBus extends StatusSubject {
  static #instance = null;

  constructor() {
    super();
    this.metrics = new DashboardMetricsObserver();
    this.attach(new NotificationObserver());
    this.attach(new AuditLogObserver());
    this.attach(this.metrics);
  }

  static getInstance() {
    if (!StatusEventBus.#instance) {
      StatusEventBus.#instance = new StatusEventBus();
    }
    return StatusEventBus.#instance;
  }
}
