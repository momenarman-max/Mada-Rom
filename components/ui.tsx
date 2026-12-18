import { X, ChevronDown } from "lucide-react";
import {
  useEffect,
  useRef,
  useId,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { type Lang, local } from "@/lib/labels";
export function Modal({
  lang,
  title,
  close,
  children,
  wide = false,
}: {
  lang: Lang;
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    let dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby={id}
    >
      <div className="dialog-title">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          className="icon"
          aria-label={local(lang)("إغلاق", "Close")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="dialog-content">{children}</div>
    </dialog>
  );
}
export function Select({
  children,
  className,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={"select " + (className || "")}>
      <select {...props}>{children}</select>
      <ChevronDown size={17} />
    </span>
  );
}
export function Switch({
  on,
  toggle,
  label,
}: {
  on: boolean;
  toggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-checked={on}
      onClick={toggle}
      aria-label={label}
    >
      <i />
    </button>
  );
}
export function ErrorText({ error }: { error: string }) {
  return error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : null;
}
