/**
 * Reading what the browser knows about a form's inputs.
 */

/**
 * Names of the fields holding input the browser cannot read, such as a date without its time.
 *
 * Developer note: such a field reports an empty value, so only `validity.badInput` tells it apart
 * from a field left blank on purpose.
 *
 * @param element The submitted form element.
 * @returns The `name` of each half-filled input.
 */
export function halfFilledFields(element: HTMLFormElement): string[] {
  return Array.from(element.elements)
    .filter((field) => field instanceof HTMLInputElement)
    .filter((field) => field.validity.badInput)
    .map((field) => field.name);
}
