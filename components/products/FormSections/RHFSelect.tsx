// RHFSelect.tsx

import Select, { StylesConfig } from "react-select";
import { Controller } from "react-hook-form";

type Option = {
  value: number | string;
  label: string;
};

type Props = {
  name: string;
  control: any;
  options: Option[];
  isMulti?: boolean;
  isDisabled?: boolean;
  isClearable?: boolean;
  placeholder?: string;
};

export default function RHFSelect({
  name,
  control,
  options,
  isMulti = false,
  isDisabled = false,
  isClearable = false,
  placeholder = "",
}: Props) {
  const styles: StylesConfig<Option, boolean> = {
    control: (base) => ({
      ...base,
      minHeight: 40,
      height: "auto",
      alignItems: isMulti ? "flex-start" : "center",
    }),
    valueContainer: (base) => ({
      ...base,
      flexWrap: "wrap",
      overflow: "visible",
      paddingTop: isMulti ? 6 : base.paddingTop,
      paddingBottom: isMulti ? 6 : base.paddingBottom,
    }),
    multiValue: (base) => ({
      ...base,
      margin: 2,
    }),
    indicatorsContainer: (base) => ({
      ...base,
      alignSelf: isMulti ? "flex-start" : "stretch",
      paddingTop: isMulti ? 6 : 0,
    }),
  };

  return (
    <Controller
      name={name}
      control={control}
      render={({ field }) => {
        const getValue = () => {
          if (isMulti) {
            return options.filter((o) => field.value?.includes(o.value));
          }
          return options.find((o) => o.value === field.value) || null;
        };

        return (
          <Select
            options={options}
            value={getValue()}
            isMulti={isMulti}
            isDisabled={isDisabled}
            isClearable={isClearable}
            placeholder={placeholder || "Select..."}
            styles={styles}
            onChange={(val: any) => {
              if (isMulti) {
                field.onChange(val?.map((v: any) => v.value) || []);
              } else {
                field.onChange(val ? val.value : null);
              }
            }}
          />
        );
      }}
    />
  );
}