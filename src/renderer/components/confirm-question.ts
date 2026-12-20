export interface ConfirmQuestion {
  readonly title: string;
  readonly body: string;
  readonly details?: readonly string[];
  readonly confirm: string;
  readonly danger: boolean;
}
