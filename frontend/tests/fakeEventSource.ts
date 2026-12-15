/**
 * EventSource stand-in for job progress tests.
 */
import { act } from "@testing-library/react";

/** Minimal EventSource stand-in: tests push named events into the open streams. */
export class FakeEventSource extends EventTarget {
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readonly url: string;
  readyState = 1;

  /** @param url Stream URL the app opened. */
  constructor(url: string) {
    super();
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  /** Mark the stream closed, like the browser does. */
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }

  /** Give up on the stream, as the browser does after a non-stream answer such as a 502. */
  fail() {
    act(() => {
      this.readyState = FakeEventSource.CLOSED;
      this.dispatchEvent(new Event("error"));
    });
  }

  /**
   * Deliver one stored job event, as the backend formats it.
   *
   * @param type Event type (SSE `event:` field).
   * @param data Event data.
   */
  emit(type: string, data: Record<string, unknown> = {}) {
    const body = JSON.stringify({ seq: 1, at: "2026-12-08T10:00:00Z", data: { type, ...data } });
    act(() => {
      this.dispatchEvent(new MessageEvent(type, { data: body }));
    });
  }
}
