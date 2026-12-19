"""Trusted limits that sit outside the model: call count, spend, rate, wall time and cancellation.

The LLM adapter asks the guard before every call. A refusal raises, CrewAI stops, and the job reports
failed with the reason. Nothing here depends on what a model says.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Callable

from .policy import RuntimePolicy


class GuardStop(RuntimeError):
    """The job must stop now. `kind` is one of budget, calls, timeout, cancelled, rate."""

    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind


@dataclass
class Usage:
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0
    models: list[str] = field(default_factory=list)


class Guard:
    def __init__(self, policy: RuntimePolicy, clock: Callable[[], float] = time.monotonic, cancelled: Callable[[], str | None] | None = None,
                 sleep: Callable[[float], None] = time.sleep):
        self.policy = policy
        self.clock = clock
        self.sleep = sleep
        self.started = clock()
        self.usage = Usage()
        self._calls_at: list[float] = []
        self._cancelled = cancelled or (lambda: None)
        self._cancel_reason: str | None = None
        self._lock = threading.Lock()

    def cancel(self, reason: str) -> None:
        self._cancel_reason = reason

    def check(self) -> None:
        """Raises if the job may not continue at all."""
        reason = self._cancel_reason or self._cancelled()
        if reason:
            raise GuardStop("cancelled", f"Cancelled: {reason}")
        if self.clock() - self.started > self.policy.max_runtime_s:
            raise GuardStop("timeout", f"Stopped after the {self.policy.max_runtime_s} s limit.")

    def before_call(self, estimated_cost_usd: float = 0.0) -> int:
        """Reserves the next model call. Returns its number (1-based)."""
        with self._lock:
            self.check()
            if self.usage.calls >= self.policy.max_model_calls:
                raise GuardStop("calls", f"Stopped: the job's limit of {self.policy.max_model_calls} model calls is used.")
            if self.usage.cost_usd + estimated_cost_usd > self.policy.budget_usd + 1e-9:
                raise GuardStop("budget", f"Stopped: the call would pass the job's ${self.policy.budget_usd:.2f} budget.")
            now = self.clock()
            self._calls_at = [t for t in self._calls_at if now - t < 60]
            if len(self._calls_at) >= self.policy.max_rpm:
                # Pace like CrewAI's max_rpm (the cap that ended the 429s on the old VPS): wait for the
                # oldest call to leave the minute, unless the wait would pass the job's time limit.
                wait = 60 - (now - self._calls_at[0]) + 0.05
                if now + wait - self.started > self.policy.max_runtime_s:
                    raise GuardStop("rate", f"Stopped: more than {self.policy.max_rpm} calls in a minute, and waiting would pass the {self.policy.max_runtime_s} s limit.")
                self.sleep(wait)
                self.check()
                now = self.clock()
                self._calls_at = [t for t in self._calls_at if now - t < 60]
            self._calls_at.append(now)
            self.usage.calls += 1
            return self.usage.calls

    def after_call(self, model: str, input_tokens: int, output_tokens: int, cost_usd: float) -> None:
        with self._lock:
            self.usage.input_tokens += max(0, int(input_tokens))
            self.usage.output_tokens += max(0, int(output_tokens))
            self.usage.cost_usd += max(0.0, float(cost_usd))
            if model and model not in self.usage.models:
                self.usage.models.append(model)
            if self.usage.cost_usd > self.policy.budget_usd + 1e-9:
                # Reported cost passed the budget (a provider priced the call higher than estimated).
                raise GuardStop("budget", f"Stopped: spend ${self.usage.cost_usd:.4f} passed the ${self.policy.budget_usd:.2f} budget.")

    def elapsed_s(self) -> float:
        return round(self.clock() - self.started, 2)
