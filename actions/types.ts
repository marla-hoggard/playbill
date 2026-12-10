export type FormActionState<T extends Record<string, unknown> = Record<string, string>> = {
  message: string | null;
  fieldErrors: Partial<Record<keyof T, string[]>>;
  success: boolean;
};
