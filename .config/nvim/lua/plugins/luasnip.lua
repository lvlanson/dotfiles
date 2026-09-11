local function is_math()
	local line = vim.api.nvim_get_current_line()
	local col = vim.fn.col(".") - 1
	local before = line:sub(1, col)
	local after = line:sub(col + 1)
	-- inline math $
	if before:match("%$[^$]*$") and after:match("^[^$]*%$") then
		return true
	end
	-- display math $$ ... $$
	if before:match("%$%$[^$]*$") and after:match("^[^$]*%$%$") then
		return true
	end
	return false
end

local untrigger = function()
	-- get the snippet
	local snip = require("luasnip").session.current_nodes[vim.api.nvim_get_current_buf()].parent.snippet
	-- get its trigger
	local trig = snip.trigger
	-- replace that region with the trigger
	local node_from, node_to = snip.mark:pos_begin_end_raw()
	vim.api.nvim_buf_set_text(0, node_from[1], node_from[2], node_to[1], node_to[2], { trig })
	-- reset the cursor-position to ahead the trigger
	vim.fn.setpos(".", { 0, node_from[1] + 1, node_from[2] + 1 + string.len(trig) })
end

local function math_snip(trig)
	return { trig = trig, snippetType = "autosnippet", condition = is_math }
end

return {
	"L3MON4D3/LuaSnip",
	-- follow latest release.
	version = "v2.*", -- Replace <CurrentMajor> by the latest released major (first number of latest release)
	-- install jsregexp (optional!).
	build = "make install_jsregexp",
	config = function()
		require("luasnip").setup({
			enable_autosnippets = true,
			store_selection_keys = "<Tab>",
			history = true,
		})

		local ls = require("luasnip")
		local snippet = ls.snippet
		local t = ls.text_node
		local i = ls.insert_node
		local add = ls.add_snippets
		local math = "markdown"

		local snippets = {
			snippet({ trig = "mk", snippetType = "autosnippet" }, { t("$"), i(1), t("$"), i(0) }),
			snippet({ trig = "MK", snippetType = "autosnippet" }, { t({ "$$" }), i(1), t({ "$$" }), i(0) }),
			snippet(
				{ trig = "ALIGN", wordTrig = true },
				{ t({ "$$\\begin{align}", "" }), i(1), t({ "", "\\end{align}$$" }) }
			),

			-- formatting
			snippet(math_snip("bm"), { t("\\boldsymbol{"), i(1), t("}"), i(0) }),
			snippet(math_snip("_"), { t("_{"), i(1), t("}"), i(0) }),
			snippet(math_snip("mcal"), { t("\\mathcal{"), i(1), t("}"), i(0) }),
			snippet(math_snip("..."), { t("\\ldots") }),
			snippet(math_snip("set"), { t("\\{"), i(1), t("\\}") }),
			snippet(math_snip("Bmatrix"), { t("\\begin{bmatrix}"), i(1), t("\\end{bmatrix}"), i(0) }),

			-- operators
			snippet(math_snip("sum"), { t("\\sum_{"), i(1), t("}^{"), i(2), t("}") }),
			snippet(math_snip("eval"), { t("\\left.\\vphantom{"), i(1), t("}\\right\\vert_{"), i(2), t("}"), i(0) }),
			snippet(math_snip("inn"), { t("\\in") }),
			snippet(math_snip("subset"), { t("\\subset") }),
			snippet(math_snip("partial"), { t("\\partial") }),
			snippet(math_snip("mbb"), { t("\\mathbb{"), i(1), t("}"), i(0) }),
			snippet(math_snip("equiv"), { t("\\equiv") }),
			snippet(math_snip("infty"), { t("\\infty") }),

			-- operations
			snippet(math_snip("mod"), { t("\\text{ mod }") }),
			snippet(math_snip("neq"), { t("\\neq") }),
			snippet(math_snip("geq"), { t("\\geq") }),
			snippet(math_snip("leq"), { t({ "\\leq" }) }),
			snippet(math_snip("<<"), { t("\\ll") }),
			snippet(math_snip(">>"), { t("\\gg") }),
			snippet(math_snip("inp"), { t("\\langle\\, "), i(1), t(" \\, , \\,"), i(2), t("\\,\\rangle") }),
			snippet(math_snip("\\\\\\"), { t("\\setminus") }),
			snippet(math_snip("times"), { t("\\times") }),
			snippet(math_snip("frac"), { t("\\frac{"), i(1), t("}{"), i(2), t("}"), i(0) }),
			snippet(
				math_snip("norm"),
				{ t("\\left\\vert\\left\\vert\\, "), i(1), t(" \\,\\right\\vert\\right\\vert"), i(0) }
			),
			snippet(math_snip("cap"), { t("\\cap") }),
			snippet(math_snip("cup"), { t("\\cup") }),
			snippet(math_snip("hodge"), { t("\\star") }),
			snippet(math_snip("sign"), { t("\\text{sign}") }),

			-- greek letters
			snippet(math_snip("@l"), { t("\\lambda") }),
			snippet(math_snip("@e"), { t("\\varepsilon") }),
			snippet(math_snip("€e"), { t("\\epsilon") }),
			snippet(math_snip("@g"), { t("\\gamma") }),
			snippet(math_snip("@c"), { t("\\chi") }),
			snippet(math_snip("@s"), { t("\\sigma") }),
			snippet(math_snip("@p"), { t("\\pi") }),
			snippet(math_snip("@d"), { t("\\delta") }),
			snippet(math_snip("@a"), { t("\\alpha") }),
			snippet(math_snip("@b"), { t("\\beta") }),
			snippet(math_snip("phi"), { t("\\phi") }),
			snippet(math_snip("@PH"), { t("\\phi") }),
			snippet(math_snip("psi"), { t("\\psi") }),
			snippet(math_snip("@PS"), { t("\\psi") }),
			snippet(math_snip("@t"), { t("\\tau") }),
			snippet(math_snip("tau"), { t("\\tau") }),

			-- special letters
			snippet(math_snip("ell"), { t("\\ell") }),

			-- decorators
			snippet(math_snip("hat"), { t("\\widehat{"), i(1), t("}"), i(0) }),
			snippet(math_snip("tilde"), { t("\\widetilde{"), i(1), t("}"), i(0) }),
			snippet(math_snip("diff"), { t("\\text{d}") }),
			snippet(math_snip("QED"), { t({ "$$\\tag*{$\\square$}$$" }) }),

			-- arrows
			snippet(math_snip("\\longleftarrow>"), { t("\\longleftrightarrow") }),
			snippet(math_snip("-->"), { t("\\longrightarrow") }),
			snippet(math_snip("<--"), { t("\\longleftarrow") }),
			snippet(math_snip("==>"), { t("\\implies") }),
			snippet(math_snip("<=="), { t("\\Longleftarrow") }),
			snippet(math_snip("\\Longleftarrow>"), { t("\\iff") }),
		}
		add(math, snippets)

		-- change exit snippet to ctrl enter
		vim.keymap.set({ "i", "s" }, "<C-CR>", function()
			if ls.jumpable(1) then
				ls.jump(1)
			else
				if ls.in_snippet() then
					ls.jump(1)
				end
			end
		end, { silent = true })

		-- undo expansion
		vim.keymap.set({ "i", "s" }, "<C-BS>", function()
			if ls.in_snippet() then
				untrigger()
				ls.unlink_current()
			end
		end, { silent = true })
	end,
}
