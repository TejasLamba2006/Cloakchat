import { v4 as uuidv4 } from 'uuid';

/**
 * Snapchat's chat input row is [camera] [text box] [emoji] [upload]. Our buttons go between the text box and the first
 * button on its right, and copy that one's class: the camera button's has its gap on the wrong side.
 * shortcut: assumes textbox > input area > wrapper sits in the row; re-anchor if Snapchat changes the layout.
 */
export function getChatBar() {
  const textBox = document.querySelector('[role="textbox"]')?.parentElement?.parentElement;
  const rightButton = textBox?.parentElement?.querySelector<HTMLButtonElement>(':scope > div ~ button');
  return textBox != null && rightButton != null ? { textBox, rightButton } : null;
}

export function generateTagName(): string {
  const prefix = String.fromCharCode(Math.floor(Math.random() * 26) + 97);
  return `${prefix}${uuidv4()}`;
}
