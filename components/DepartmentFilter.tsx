"use client";

import { useId } from "react";
import type { DepartmentOption } from "@/lib/management";

export default function DepartmentFilter({ value, options, onChange, className, emptyLabel = "All departments" }: {
  value: string;
  options: readonly DepartmentOption[];
  onChange: (department: string) => void;
  className?: string;
  emptyLabel?: string;
}) {
  const id = useId();
  return <label className={className} htmlFor={id}>Department
    <select id={id} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{emptyLabel}</option>
      {options.map(option => <option value={option.code} key={option.code}>{option.name}</option>)}
    </select>
  </label>;
}
