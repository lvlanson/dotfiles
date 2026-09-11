return {
	"MeanderingProgrammer/render-markdown.nvim",
	dependencies = { "nvim-treesitter/nvim-treesitter", { "nvim-mini/mini.icons", opts = {} } }, -- if you use standalone mini plugins
	-- dependencies = { 'nvim-treesitter/nvim-treesitter', 'nvim-tree/nvim-web-devicons' }, -- if you prefer nvim-web-devicons
	---@module 'render-markdown'
	---@type render.md.UserConfig
	config = function()
		require("render-markdown").setup({
			render_modes = true,
			callout = {
				definition = {
					raw = "[!def]",
					rendered = "📖 Definition",
					highlight = "RenderMarkdownSuccess",
					category = "obsidian",
				},
				remark = {
					raw = "[!remark]",
					rendered = "💡 Remark",
					highlight = "RenderMarkdownWarning",
					category = "obsidian",
				},
				theorem = {
					raw = "[!theorem]",
					rendered = "🖋 Theorem",
					highlight = "RenderMarkdownSuccess",
					category = "obsidian",
				},
				proof = {
					raw = "[!proof]",
					rendered = "↳ Proof",
					highlight = "RenderMarkdownQuote",
					category = "obsidian",
				},
				lemma = {
					raw = "[!lemma]",
					rendered = "⇛ Lemma",
					highlight = "RenderMarkdownInfo",
					category = "obsidian",
				},
			},
			quote = {
				repeat_linebreak = true,
			},
		})
	end,
}
