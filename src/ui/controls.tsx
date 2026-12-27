import type { ReactNode } from "react";
import { CrayonIcon } from "./icons";

/** Opens the page of a project. In sight only while its row is under the pointer, or when the keyboard is on it. */
export function Crayon({ project, onClick }: { project: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="crayon"
      aria-label={`Customize ${project}`}
      title="Customize"
      onClick={onClick}
    >
      <CrayonIcon />
    </button>
  );
}

export function Toggle(props: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="setting">
      <span>
        {props.children}
        {props.hint && <small>{props.hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={props.on}
        checked={props.on}
        onChange={(e) => props.onChange(e.target.checked)}
      />
    </label>
  );
}

export function Choice<T extends string | number | null>(props: {
  name: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="setting">
      <legend>{props.name}</legend>
      <span aria-hidden="true">{props.name}</span>
      <span className="choice">
        {props.options.map((o) => (
          <label key={o.label}>
            <input
              type="radio"
              name={props.name}
              className="sr-only"
              checked={props.value === o.value}
              onChange={() => props.onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </span>
    </fieldset>
  );
}
