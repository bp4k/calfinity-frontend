import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/** Opens a Fluent Dropdown (found by its label or element) and picks an option by its visible text. */
export async function chooseOption(
  dropdown: string | HTMLElement,
  option: string | RegExp,
) {
  const combobox =
    typeof dropdown === 'string' ? screen.getByLabelText(dropdown) : dropdown
  await userEvent.click(combobox)
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

/** The option text a Fluent Dropdown currently shows. */
export function selectedOption(dropdown: string | HTMLElement) {
  const combobox =
    typeof dropdown === 'string' ? screen.getByLabelText(dropdown) : dropdown
  return combobox.textContent ?? ''
}
