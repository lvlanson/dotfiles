return {
	"mrcjkb/rustaceanvim",
	version = "^6",
	lazy = false, -- the plugin lazy-loads itself on ft=rust
	dependencies = { "mfussenegger/nvim-dap" }, -- optional, for debugging
	init = function()
		vim.g.rustaceanvim = {
			tools = {
				float_win_config = { border = "rounded" },
			},
			server = {
				on_attach = function(_, bufnr)
					vim.lsp.inlay_hint.enable(true, { bufnr = bufnr })
					local map = function(keys, fn, desc)
						vim.keymap.set("n", keys, fn, { buffer = bufnr, desc = "Rust: " .. desc })
					end
					map("<leader>ca", function()
						vim.cmd.RustLsp("codeAction")
					end, "[C]ode [A]ction")
					map("K", function()
						vim.cmd.RustLsp({ "hover", "actions" })
					end, "Hover actions")
					map("<leader>re", function()
						vim.cmd.RustLsp("explainError")
					end, "[R]ust [E]xplain error")
					map("<leader>rd", function()
						vim.cmd.RustLsp("renderDiagnostic")
					end, "[R]ust [D]iagnostic (rendered)")
					map("<leader>rt", function()
						vim.cmd.RustLsp("testables")
					end, "[R]ust [T]estables")
					map("<leader>rr", function()
						vim.cmd.RustLsp("runnables")
					end, "[R]ust [R]unnables")
					map("<leader>rD", function()
						vim.cmd.RustLsp("debuggables")
					end, "[R]ust [D]ebuggables")
					map("<leader>rm", function()
						vim.cmd.RustLsp("expandMacro")
					end, "[R]ust expand [M]acro (PyO3!)")
				end,
				default_settings = {
					["rust-analyzer"] = {
						-- clippy on save; lint levels come from [lints] in veq-core/Cargo.toml
						check = { command = "clippy", extraArgs = { "--no-deps" } },
						cargo = {
							buildScripts = { enable = true }, -- needed: pyo3 build.rs finds Python
							-- Do NOT use allFeatures: the optional Enzyme feature needs nightly.
							-- Pin per project instead (see below).
						},
						procMacro = { enable = true }, -- #[pyfunction], #[pymodule], ...
						inlayHints = {
							closureReturnTypeHints = { enable = "with_block" },
							lifetimeElisionHints = { enable = "skip_trivial" },
						},
						-- rustfmt via conform already; LSP formatting stays as fallback
						rustfmt = { extraArgs = {} },
					},
				},
			},
		}
	end,
}
