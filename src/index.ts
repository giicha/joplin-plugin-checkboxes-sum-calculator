import joplin from 'api';
import { SettingItemType } from 'api/types';

joplin.plugins.register({
	onStart: async function() {
		await joplin.settings.registerSettings({
			'isPanelVisible': {
				value: true, // visibility on a first start
				type: SettingItemType.Bool,
				public: false,
				label: 'Is Checkbox Sum Panel Visible',
			},
		});

		const panels = joplin.views.panels;
		const view = await panels.create('checkbox_sum_panel');

		let isPanelVisible: boolean = await joplin.settings.value('isPanelVisible');

		await panels.setHtml(view, '<div style="padding: 10px; font-family: sans-serif;"><h3>Checked Sum:</h3><h1 style="color: #2da44e; font-size: 36px; margin: 0;"><b>0</b></h1></div>');
		await (panels as any).show(view, isPanelVisible);

		// Helper function to strip HTML tags and web spaces from string content safely
		function stripHtml(html: string): string {
			if (!html) {
				return "";
			}
			return html
				.replace(/<\/?[^>]+(>|\$)/g, "")
				.replace(/&nbsp;/gi, "")
				.replace(/\s+/g, " ")
				.trim();
		}

		// Core function to calculate the sum and refresh the UI layout
		async function updateSum() {
			const note = await joplin.workspace.selectedNote();
			if (!note || !note.body) {
				await panels.setHtml(view, '<div style="padding: 10px; font-family: sans-serif;"><h3>Checked Sum:</h3><h1 style="color: #2da44e; font-size: 36px; margin: 0;"><b>0</b></h1></div>');
				return;
			}

			let totalCheckedSum: number = 0;
			let totalUncheckedSum: number = 0;
			const numberRegex: RegExp = /\d+(?:[\.,]\d+)?/g;
			
			// Array to store dynamically generated HTML string snippets for the Details layout block
			let detailsLines: string[] = [];
			const noteBody: string = note.body;
			
			// Infrastructure array targets matching objects via strict type configurations
			const rowMatches: { index: number; type: 'html' | 'md'; content: RegExpExecArray }[] = [];
			
			// --- STEP 1: Scan and register HTML table rows ---
			const trRegex: RegExp = /<tr[^>]*>([\s\(\S\)]*?)<\/tr>/gi;
			let trMatch: RegExpExecArray | null;

			while ((trMatch = trRegex.exec(noteBody)) !== null) {
				rowMatches.push({
					index: trMatch.index,
					type: 'html',
					content: trMatch
				});
			}

			// --- STEP 2: Scan and register standard Markdown checklist elements ---
			const mdRegex: RegExp = /^\s*-\s+\[([ xX])\]([^\n\r]*)/gm;
			let mdMatch: RegExpExecArray | null;

			while ((mdMatch = mdRegex.exec(noteBody)) !== null) {
				rowMatches.push({
					index: mdMatch.index,
					type: 'md',
					content: mdMatch
				});
			}

			// --- STEP 3: Sort all items chronologically based on their exact text position index ---
			rowMatches.sort((a, b) => a.index - b.index);

			// --- STEP 4: Process sequentially downstream ---
			for (const item of rowMatches) {
				if (item.type === 'html') {
					// --- HTML TABLE ROW PARSING PROTOCOL ---
					const rowHtmlString: string = item.content[0];
					
					const tdRegex: RegExp = /<td[^>]*>([\s\(\S\)]*?)<\/td>/gi;
					let tdMatch: RegExpExecArray | null;
					
					// 1. Собрать содержимое всех ячеек в массив для анализа
					const tdContentMatches: string[] = [];
					while ((tdMatch = tdRegex.exec(rowHtmlString)) !== null) {
						tdContentMatches.push(tdMatch[0]);
					}
					tdRegex.lastIndex = 0; // Сброс индекс

					// Подсчитываем РЕАЛЬНЫЕ чекбоксы в строке таблицы
					let checkboxCount = 0;
					let isSingleCheckedRow = false; 

					for (const cellHtmlText of tdContentMatches) {
						// Чекбокс детектируется, если ячейка содержит класс joplin-checklist или теги списка чекбоксов
						const hasRealCheckbox = /class="[^"]*(?:checked|checkbox|joplin-checklist)[^"]*"/i.test(cellHtmlText) || /<li[^>]*>/i.test(cellHtmlText);
						if (hasRealCheckbox) {
							checkboxCount++;
							if (/class="[^"]*checked[^"]*"/i.test(cellHtmlText)) {
								isSingleCheckedRow = true;
							}
						}
					}

					if (checkboxCount > 0) {
						let rowTexts: string[] = [];
						let rowSumChecked: number = 0;
						let rowSumUnchecked: number = 0;
						let hasCheckedContent = false;

						// 2. Основной проход и разбор ячеек по условию количества чекбоксов
						while ((tdMatch = tdRegex.exec(rowHtmlString)) !== null) {
							const cellHtml: string = tdMatch[0];
							const cleanRawText: string = stripHtml(cellHtml);
							
							if (cleanRawText.length > 0) {
								const isCellChecked = /class="[^"]*checked[^"]*"/i.test(cellHtml);
								const isCellBold: boolean = /<b[^>]*>.*?<\/b>|<strong[^>]*>.*?<\/strong>|font-weight:\s*bold/gi.test(cellHtml);
								let formattedText: string = cleanRawText;
								
								if (isCellBold) {
									// Игнорируем жирные числа
									formattedText = cleanRawText.replace(numberRegex, (num: string) => `<mark style="background-color: #fff2a3; color: #5d4037; padding: 0 2px; border-radius: 2px;">${num}</mark>`);
								} else {
									const cellNumbers: RegExpMatchArray | null = cleanRawText.match(numberRegex);
									
									// Применяем гибридное правило
									if (checkboxCount <= 1) {
										// СЦЕНАРИЙ А: Чекбокс всего один на строку. Статус строки определяет судьбу всех чисел ряда.
										if (isSingleCheckedRow) {
											hasCheckedContent = true;
											formattedText = cleanRawText.replace(numberRegex, (num: string) => `<mark style="background-color: #d1f5d3; color: #1b5e20; padding: 0 2px; border-radius: 2px; font-weight: bold;">${num}</mark>`);
											if (cellNumbers) {
												for (const numStr of cellNumbers) {
													rowSumChecked += parseFloat(numStr.replace(',', '.'));
												}
											}
										} else {
											formattedText = cleanRawText.replace(numberRegex, (num: string) => `<mark style="background-color: #f0f0f0; color: #666; padding: 0 2px; border-radius: 2px;">${num}</mark>`);
											if (cellNumbers) {
												for (const numStr of cellNumbers) {
													rowSumUnchecked += parseFloat(numStr.replace(',', '.'));
												}
											}
										}
									} else {
										// СЦЕНАРИЙ Б: В строке НЕСКОЛЬКО чекбоксов. Считаем строго поклеточно.
										if (isCellChecked) {
											hasCheckedContent = true;
											formattedText = cleanRawText.replace(numberRegex, (num: string) => `<mark style="background-color: #d1f5d3; color: #1b5e20; padding: 0 2px; border-radius: 2px; font-weight: bold;">${num}</mark>`);
											if (cellNumbers) {
												for (const numStr of cellNumbers) {
													rowSumChecked += parseFloat(numStr.replace(',', '.'));
												}
											}
										} else {
											formattedText = cleanRawText.replace(numberRegex, (num: string) => `<mark style="background-color: #f0f0f0; color: #666; padding: 0 2px; border-radius: 2px;">${num}</mark>`);
											if (cellNumbers) {
												for (const numStr of cellNumbers) {
													rowSumUnchecked += parseFloat(numStr.replace(',', '.'));
												}
											}
										}
									}
								}
								rowTexts.push(formattedText);
							}
						}

						// Накапливаем глобальную аналитику раздельно
						totalCheckedSum += rowSumChecked;
						totalUncheckedSum += rowSumUnchecked;

						// В список Details выводим сумму выполненного в этой строке
						if (hasCheckedContent && rowSumChecked > 0) {
							const displayRowSum = Number(rowSumChecked.toFixed(2));
							detailsLines.push(`<b>${displayRowSum}</b> (${rowTexts.join(' - ')})`);
						}
					}
				} else {
					// --- STANDARD MARKDOWN LINE PARSING PROTOCOL ---
					const statusChar: string = item.content[1];
					const isChecked: boolean = (statusChar.trim().toLowerCase() === 'x');
					const lineContent: string = item.content[2];
					
					if (lineContent && lineContent.trim().length > 0) {
						let lineSum: number = 0;
						const cleanLine: string = lineContent.trim();
						
						let processedMd: string = cleanLine
							.replace(/\*\*([\s\(\S\)]*?)\*\*/g, (m, boldText) => {
								const shieldedText = boldText.replace(numberRegex, (num: string) => `<mark class="sum-ignored" style="background-color: rgba(234, 179, 8, 0.18); color: #ca8a04; padding: 0 2px; border-radius: 2px; font-weight: bold;">${num}</mark>`);
								return `<b>${shieldedText}</b>`;
							})
							.replace(/__([\s\(\S\)]*?)__/g, (m, boldText) => {
								const shieldedText = boldText.replace(numberRegex, (num: string) => `<mark class="sum-ignored" style="background-color: rgba(234, 179, 8, 0.18); color: #ca8a04; padding: 0 2px; border-radius: 2px; font-weight: bold;">${num}</mark>`);
								return `<b>${shieldedText}</b>`;
							});

						let tempTextForMath = processedMd;
						tempTextForMath = tempTextForMath.replace(/<mark class=["']sum-ignored["'][^>]*>.*?<\/mark>/gi, '');
						
						const regularNumbers: RegExpMatchArray | null = tempTextForMath.match(numberRegex);
						if (regularNumbers) {
							for (const numStr of regularNumbers) {
								const parsedVal = parseFloat(numStr.replace(',', '.'));
								if (!isNaN(parsedVal)) {
									lineSum += parsedVal;
								}
							}
						}

						const parts = processedMd.split(/(<mark[^>]*>.*?<\/mark>|<b>.*?<\/b>)/g);
						let lineFormattedParts: string[] = [];

						for (const part of parts) {
							if (part.startsWith('<mark') || part.startsWith('<b>')) {
								lineFormattedParts.push(part);
							} else {
								let markedPart = part;
								if (isChecked) {
									markedPart = part.replace(numberRegex, (num: string) => `<mark style="background-color: rgba(5, 150, 105, 0.14); color: #059669; padding: 0 2px; border-radius: 2px; font-weight: bold;">${num}</mark>`);
								} else {
									markedPart = part.replace(numberRegex, (num: string) => `<mark style="background-color: rgba(128, 128, 128, 0.12); color: var(--joplin-color-faded, #64748b); padding: 0 2px; border-radius: 2px;">${num}</mark>`);
								}
								lineFormattedParts.push(markedPart);
							}
						}

						let finalLineContent: string = lineFormattedParts.join('');
						finalLineContent = finalLineContent.replace(/<\/?b[^>]*>/gi, '');

						const displayLineSum: number = Number(lineSum.toFixed(2));
						
						if (isChecked) {
							totalCheckedSum += Number(lineSum);
							detailsLines.push(`<b>${displayLineSum}</b> (${finalLineContent})`);
						} else {
							totalUncheckedSum += Number(lineSum);
						}
					}
				}
			}
		// --- STEP 5: Build HTML nodes dynamically for the Details collection ---
			let detailsHtml: string = '';
			if (detailsLines.length > 0) {
				const bracketColor = 'var(--joplin-divider-color, rgba(128, 128, 128, 0.3))';
				const capStyle = `position: absolute; left: 0; width: 1px; height: 2px; background: ${bracketColor};`;

				detailsHtml = `
					<div style="margin-top: 12px;">
						<div style="font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--joplin-color-faded, #64748b); margin-bottom: 4px;">
							Details
						</div>
						<div style="display: flex; flex-direction: column; gap: 3px;">
				`;
				for (const line of detailsLines) {
					detailsHtml += `
						<div style="
							position: relative;
							padding: 3px 6px 3px 8px;
							border-left: 2px solid ${bracketColor};
							font-size: 12px;
							color: var(--joplin-color, #1e293b);
							line-height: 1.35;
							word-break: break-word;
						">
							<span style="${capStyle} top: 0;"></span>
							${line}
							<span style="${capStyle} bottom: 0;"></span>
						</div>
					`;
				}
				detailsHtml += `</div></div>`;
			}

			const displayCheckedSum: number = Number(totalCheckedSum.toFixed(2));
			const displayUncheckedSum: number = Number(totalUncheckedSum.toFixed(2));
			const displayGrandTotalSum: number = Number((totalCheckedSum + totalUncheckedSum).toFixed(2));

			// --- STEP 6: Render Analytics Summary (Compact Vertical) ---
			const analyticsHtml: string = `
				<div style="
					margin-top: 10px;
					padding: 5px 8px;
					background: rgba(128, 128, 128, 0.03);
					border-top: 1px solid var(--joplin-divider-color, rgba(128, 128, 128, 0.15));
					border-bottom: 1px solid var(--joplin-divider-color, rgba(128, 128, 128, 0.15));
					display: flex;
					flex-direction: column;
					gap: 3px;
					line-height: 1.2;
					font-variant-numeric: tabular-nums;
				">
					<div>
						<div style="font-size: 9px; text-transform: uppercase; color: var(--joplin-color-faded, #64748b);">Checked</div>
						<div style="font-size: 13px; font-weight: 600; color: #059669;">${displayCheckedSum}</div>
					</div>
					<div style="border-top: 1px solid var(--joplin-divider-color, rgba(128, 128, 128, 0.1)); padding-top: 3px;">
						<div style="font-size: 9px; text-transform: uppercase; color: var(--joplin-color-faded, #64748b);">Unchecked</div>
						<div style="font-size: 13px; font-weight: 600; color: #64748b;">${displayUncheckedSum}</div>
					</div>
					<div style="border-top: 1px solid var(--joplin-divider-color, rgba(128, 128, 128, 0.1)); padding-top: 3px;">
						<div style="font-size: 9px; text-transform: uppercase; color: var(--joplin-color-faded, #64748b);">Total</div>
						<div style="font-size: 14px; font-weight: 700; color: var(--joplin-color, #0f172a);">${displayGrandTotalSum}</div>
					</div>
				</div>
			`;

			// --- STEP 7: Flush layout changes straight into the Joplin side UI view pane ---
			await panels.setHtml(view, `
				<div style="
					padding: 8px;
					font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
					box-sizing: border-box;
					height: 100vh;
					overflow-y: auto;
					color: var(--joplin-color, #1e293b);
					background: var(--joplin-background-color, transparent);
				">
					<!-- Hero Checked Sum (Flat) -->
					<div style="padding: 4px 2px 8px 2px; border-bottom: 1px solid var(--joplin-divider-color, rgba(128, 128, 128, 0.15));">
						<div style="font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--joplin-color-faded, #64748b);">
							Checked Sum
						</div>
						<div style="font-size: 28px; font-weight: 700; color: #059669; line-height: 1.15; margin-top: 2px; font-variant-numeric: tabular-nums;">
							${displayCheckedSum}
						</div>
					</div>

					${detailsHtml}
					${analyticsHtml}

					<!-- Collapsible Notice (No Rounded Pills) -->
					<details style="margin-top: 10px; font-size: 11px; color: var(--joplin-color-faded, #64748b);">
						<summary style="cursor: pointer; user-select: none; font-weight: 600; padding: 4px 0; outline: none;">
							Notice & Rules
						</summary>
						<div style="margin-top: 4px; padding-left: 6px; border-left: 2px solid var(--joplin-divider-color, rgba(128, 128, 128, 0.2)); line-height: 1.4;">
							<div style="margin-bottom: 3px;">• Same units required. No auto-convert.</div>
							<div style="margin-bottom: 3px;">• All numbers in the row are added up (e.g., model IDs), except those in <strong style="color: var(--joplin-color, #000);">bold</strong>.</div>
							<div style="margin-bottom: 3px;">• Counted numbers are highlighted in <span style="color: #059669; font-weight: 700;">green</span>.</div>
							<div>• Ignored numbers are highlighted in <span style="color: #ca8a04; font-weight: 600;">yellow</span>.</div>
						</div>
					</details>
				</div>
			`);
		}

		// Configure action command to intercept toolbar visibility requests
		await joplin.commands.register({
			name: 'toggleCheckboxSumPanel',
			label: 'Toggle Checkbox Sum Calculator',
			iconName: 'fas fa-plus-square',
			execute: async () => {
				isPanelVisible = !isPanelVisible;
				await joplin.settings.setValue('isPanelVisible', isPanelVisible);
				await (panels as any).show(view, isPanelVisible);
				if (isPanelVisible) {
					updateSum();
				}
			},
		});

		// Attach command handle onto the primary visual interface node
		await joplin.views.toolbarButtons.create(
			'toggleCheckboxSumPanelButton', 
			'toggleCheckboxSumPanel', 
			'noteToolbar' as any
		);

		// Workspace Event Listeners
		await joplin.workspace.onNoteChange(() => {
			if (isPanelVisible) {
				updateSum();
			}
		});

		await joplin.workspace.onNoteSelectionChange(() => {
			if (isPanelVisible) {
				updateSum();
			}
		});

		// Initial application bootstrap calculation execution
		if (isPanelVisible) {
			updateSum();
		}
	},
});
