"use client";

import { useId } from "react";
import type { DepartmentOption } from "@/lib/management";

type FilterProps = {
  value: string;
  options: readonly DepartmentOption[];
  onChange: (value: string) => void;
  className?: string;
  emptyLabel?: string;
};

function AssignmentFilter({ value, options, onChange, className, emptyLabel, label }: FilterProps & { label: string }) {
  const id = useId();
  return <label className={className} htmlFor={id}>{label}
    <select id={id} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{emptyLabel}</option>
      {options.map(option => <option value={option.code} key={option.code}>{option.name}</option>)}
    </select>
  </label>;
}

export default function DepartmentFilter({ emptyLabel = "All departments", ...props }: FilterProps) {
  return <AssignmentFilter {...props} label="Department" emptyLabel={emptyLabel} />;
}

export function JobFilter({ emptyLabel = "All jobs", ...props }: FilterProps) {
  return <AssignmentFilter {...props} label="Job" emptyLabel={emptyLabel} />;
}
