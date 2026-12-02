import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Button, Field, Input, Modal, Textarea } from "./ui";

type ConfirmRequestOptions = {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
};

type TextInputRequestOptions = {
  title: string;
  description?: ReactNode;
  label: string;
  confirmLabel: string;
  cancelLabel: string;
  initialValue?: string;
  placeholder?: string;
  inputType?: "text" | "number" | "date" | "color";
  multiline?: boolean;
  maxLength?: number;
  required?: boolean;
};

type DialogRequest =
  | { id: number; type: "confirm"; options: ConfirmRequestOptions; resolve: (value: boolean) => void }
  | { id: number; type: "input"; options: TextInputRequestOptions; resolve: (value: string | null) => void };

let activeRequest: DialogRequest | null = null;
const queuedRequests: DialogRequest[] = [];
const listeners = new Set<() => void>();
let sequence = 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): DialogRequest | null {
  return activeRequest;
}

function notify(): void {
  for (const listener of listeners) listener();
}

function enqueue<T>(
  type: DialogRequest["type"],
  options: ConfirmRequestOptions | TextInputRequestOptions
): Promise<T> {
  return new Promise<T>((resolve) => {
    const id = ++sequence;
    const request = {
      id,
      type,
      options,
      resolve: resolve as (value: boolean | string | null) => void
    } as DialogRequest;
    if (activeRequest) queuedRequests.push(request);
    else activeRequest = request;
    notify();
  });
}

function resolveActive(value: boolean | string | null): void {
  const request = activeRequest;
  if (!request) return;
  activeRequest = queuedRequests.shift() ?? null;
  if (request.type === "confirm") request.resolve(value === true);
  else request.resolve(typeof value === "string" ? value : null);
  notify();
}

/** Request an accessible confirmation from the application-level dialog host. */
export function requestConfirmation(options: ConfirmRequestOptions): Promise<boolean> {
  return enqueue<boolean>("confirm", options);
}

/** Request a single labelled text/number/date/color value without a native browser prompt. */
export function requestTextInput(options: TextInputRequestOptions): Promise<string | null> {
  return enqueue<string | null>("input", options);
}

export function DialogHost() {
  const request = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const [inputValue, setInputValue] = useState("");
  useEffect(() => () => {
    const pending = [activeRequest, ...queuedRequests].filter((item): item is DialogRequest => item !== null);
    activeRequest = null;
    queuedRequests.length = 0;
    for (const item of pending) {
      if (item.type === "confirm") item.resolve(false);
      else item.resolve(null);
    }
    notify();
  }, []);
  useEffect(() => {
    setInputValue(request?.type === "input" ? request.options.initialValue ?? "" : "");
  }, [request?.id]);

  if (!request) return null;

  if (request.type === "confirm") {
    const { title, description, confirmLabel, cancelLabel, danger = true } = request.options;
    const descriptionId = `app-dialog-description-${request.id}`;
    return <Modal key={request.id} title={title} onClose={() => resolveActive(false)} descriptionId={descriptionId}>
      <div id={descriptionId} className="confirm-dialog-copy">{description}</div>
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={() => resolveActive(false)}>{cancelLabel}</Button>
        <Button type="button" variant={danger ? "danger" : "primary"} onClick={() => resolveActive(true)}>{confirmLabel}</Button>
      </div>
    </Modal>;
  }

  const { title, description, label, confirmLabel, cancelLabel, placeholder, inputType = "text", multiline = false, maxLength, required = false } = request.options;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (required && !inputValue.trim()) return;
    resolveActive(inputValue);
  }

  const descriptionId = `app-dialog-description-${request.id}`;
  return <Modal key={request.id} title={title} onClose={() => resolveActive(null)} descriptionId={description ? descriptionId : undefined}>
    <form className="form-stack" onSubmit={submit}>
      {description && <p id={descriptionId} className="confirm-dialog-copy">{description}</p>}
      <Field label={label} required={required}>
        {multiline ? <Textarea
          autoFocus
          required={required}
          maxLength={maxLength}
          rows={7}
          value={inputValue}
          placeholder={placeholder}
          onChange={(event) => setInputValue(event.target.value)}
        /> : <Input
          autoFocus
          required={required}
          type={inputType}
          maxLength={maxLength}
          value={inputValue}
          placeholder={placeholder}
          onChange={(event) => setInputValue(event.target.value)}
        />}
      </Field>
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={() => resolveActive(null)}>{cancelLabel}</Button>
        <Button type="submit" disabled={required && !inputValue.trim()}>{confirmLabel}</Button>
      </div>
    </form>
  </Modal>;
}
