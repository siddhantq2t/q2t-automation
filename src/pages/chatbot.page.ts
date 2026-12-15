/**
 * Q2T.AI Assistance chatbot page object.
 *
 * The chatbot is rendered as a floating launcher on the home page and opens a
 * right-side conversation panel. Response text may contain profile or trip
 * data, so this page object deliberately does not log response contents.
 */

import { Locator, Page } from '@playwright/test';
import { BasePage } from './base.page';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

const CHATBOT_HEADER = 'Q2T.AI Assistance';
const CHATBOT_INPUT_PLACEHOLDER = 'Ask me anything';

export class ChatbotPage extends BasePage {
  private readonly assistantRegion: Locator;
  private readonly chatInput: Locator;
  private readonly analyzingIndicator: Locator;

  constructor(page: Page) {
    super(page);
    this.assistantRegion = page
      .getByRole('region', { name: /^Q2T(?:\.AI quick assistance| chatbot)$/i })
      .filter({ visible: true });
    // Both the quick-assistance splash and the conversation view remain in the
    // DOM. Select only the currently visible input to avoid strict-mode clashes.
    this.chatInput = this.assistantRegion.locator(
      'input[placeholder="Ask me anything"]:visible, textarea[placeholder="Ask me anything"]:visible'
    );
    this.analyzingIndicator = page.getByText(/^Analyzing\b/i);
  }

  /** Open the chatbot panel from the floating launcher. */
  async open(): Promise<void> {
    if (
      (await this.assistantRegion.isVisible({ timeout: T.probe }).catch(() => false)) &&
      (await this.chatInput.isVisible({ timeout: T.probe }).catch(() => false))
    ) {
      return;
    }

    const launcherCandidates: Locator[] = [
      this.page.getByRole('button', { name: /open q2t\.ai quick assistance/i }),
      this.page.getByRole('button', { name: /q2t.*(ai|assist)|chat(bot)?/i }),
      this.page.locator('[data-testid*="chat" i], [data-testid*="assistant" i]'),
      this.page.locator('button[aria-label*="chat" i], [role="button"][aria-label*="chat" i]'),
      this.page.locator('button[title*="chat" i], [role="button"][title*="chat" i]'),
      this.page.locator('button:has(img[alt*="chat" i]), button:has(img[src*="chat" i])'),
      this.page.locator('button:has(img[alt*="assistant" i]), button:has(img[src*="assistant" i])'),
    ];

    let clicked = await this.clickFirstVisible(launcherCandidates);
    if (!clicked) {
      const bottomRightLauncher = await this.findBottomRightLauncher();
      if (bottomRightLauncher) {
        await bottomRightLauncher.click({ timeout: T.element });
        clicked = true;
      }
    }

    if (!clicked) {
      throw new Error('Q2T.AI chatbot launcher was not found on the home page');
    }

    await this.assistantRegion.waitFor({ state: 'visible', timeout: T.element });
    await this.chatInput.waitFor({ state: 'visible', timeout: T.element });
    logger.info('[CHATBOT] Q2T.AI Assistance panel opened');
  }

  /**
   * Send a prompt and return only the newly rendered assistant response text.
   * The returned text is intended for assertions and is never logged here.
   */
  async sendPromptAndWaitForResponse(prompt: string, timeout = T.page): Promise<string> {
    const normalizedPrompt = prompt.trim();
    if (!normalizedPrompt) {
      throw new Error('Chatbot prompt must not be empty');
    }

    await this.open();
    const panel = this.getChatPanel();
    const conversationBefore = await panel.innerText();

    await this.chatInput.fill(normalizedPrompt);
    await this.submitPrompt();
    await this.waitForUserPrompt(normalizedPrompt);

    logger.info(`[CHATBOT] Prompt submitted: ${normalizedPrompt}`);
    return await this.waitForNewAssistantResponse(
      panel,
      conversationBefore,
      normalizedPrompt,
      timeout
    );
  }

  /**
   * User bubbles live in `article` nodes. Do not use bare getByText — suggestion
   * chips / `.chat-nav__label` reuse the same strings and are often hidden.
   */
  private userPromptBubble(prompt: string): Locator {
    return this.getChatPanel()
      .locator('article')
      .getByText(prompt.trim(), { exact: true })
      .last();
  }

  /** Confirm that the submitted user bubble is present in the panel. */
  async isUserPromptVisible(prompt: string): Promise<boolean> {
    return await this.userPromptBubble(prompt)
      .isVisible({ timeout: T.probeLong })
      .catch(() => false);
  }

  private getChatPanel(): Locator {
    // The accessible region changes its name from "Q2T.AI quick assistance"
    // to "Q2T chatbot" when the first prompt opens the conversation view.
    return this.assistantRegion;
  }

  private async submitPrompt(): Promise<void> {
    const sendCandidates: Locator[] = [
      this.page.getByRole('button', { name: /send/i }),
      this.page.locator('button[aria-label*="send" i], [role="button"][aria-label*="send" i]'),
      this.chatInput.locator('xpath=ancestor::form[1]').locator('button:not([disabled])').last(),
      this.chatInput
        .locator('xpath=parent::*')
        .locator('button:not([disabled]), [role="button"]')
        .last(),
      this.chatInput.locator('xpath=following::button[1]'),
    ];

    const clicked = await this.clickFirstVisible(sendCandidates);
    if (!clicked) {
      // The current UI also supports Enter submission; retain it as a semantic
      // fallback if the icon-only send control has no accessible attributes.
      await this.chatInput.press('Enter');
    }
  }

  private async waitForUserPrompt(prompt: string): Promise<void> {
    await this.userPromptBubble(prompt).waitFor({ state: 'visible', timeout: T.element });
  }

  private async waitForNewAssistantResponse(
    panel: Locator,
    conversationBefore: string,
    prompt: string,
    timeout: number
  ): Promise<string> {
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      const isAnalyzing = await this.analyzingIndicator
        .last()
        .isVisible({ timeout: T.probeFast })
        .catch(() => false);

      if (!isAnalyzing) {
        const conversationAfter = await panel.innerText();
        const response = this.extractNewResponse(conversationBefore, conversationAfter, prompt);
        if (response.length > 0) {
          logger.info(`[CHATBOT] Assistant response received (${response.length} characters)`);
          return response;
        }
      }

      await this.page.waitForTimeout(PAUSE.short);
    }

    throw new Error(`Chatbot did not return a non-empty response within ${timeout}ms`);
  }

  private extractNewResponse(before: string, after: string, prompt: string): string {
    const beforeLines = new Set(this.toMeaningfulLines(before));

    return this.toMeaningfulLines(after)
      .filter(line => !beforeLines.has(line))
      .filter(line => line !== prompt && !line.startsWith(`${prompt} `))
      .filter(line => !this.isChatChromeText(line))
      .join('\n')
      .trim();
  }

  private toMeaningfulLines(text: string): string[] {
    return text
      .split(/\r?\n/)
      .map(line => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  }

  private isChatChromeText(line: string): boolean {
    return (
      line === CHATBOT_HEADER ||
      line === CHATBOT_INPUT_PLACEHOLDER ||
      /^Analyzing\b/i.test(line) ||
      /^\.{1,3}$/.test(line) ||
      /^\d+(?:\.\d+)?s$/i.test(line) ||
      /^\d{1,2}:\d{2}\s*(?:am|pm)$/i.test(line)
    );
  }

  private async clickFirstVisible(candidates: Locator[]): Promise<boolean> {
    for (const candidate of candidates) {
      const element = candidate.first();
      if (await element.isVisible({ timeout: T.probe }).catch(() => false)) {
        await element.click({ timeout: T.element });
        return true;
      }
    }

    return false;
  }

  /**
   * Geometry fallback for the icon-only floating launcher shown at the bottom
   * right of the home page when it has no stable accessible attributes.
   */
  private async findBottomRightLauncher(): Promise<Locator | null> {
    const viewport = this.page.viewportSize();
    if (!viewport) {
      return null;
    }

    const candidates = this.page.locator(
      'button, [role="button"], [class*="chat" i], [class*="bot" i], [class*="assist" i]'
    );
    const count = Math.min(await candidates.count(), 200);
    let best: { locator: Locator; distance: number } | null = null;

    for (let index = 0; index < count; index++) {
      const candidate = candidates.nth(index);
      if (!(await candidate.isVisible().catch(() => false))) {
        continue;
      }

      const box = await candidate.boundingBox();
      if (!box || box.width < 20 || box.height < 20 || box.width * box.height > 40000) {
        continue;
      }

      const right = box.x + box.width;
      const bottom = box.y + box.height;
      if (right < viewport.width * 0.7 || bottom < viewport.height * 0.65) {
        continue;
      }

      const distance = viewport.width - right + (viewport.height - bottom);
      if (!best || distance < best.distance) {
        best = { locator: candidate, distance };
      }
    }

    return best?.locator ?? null;
  }
}
