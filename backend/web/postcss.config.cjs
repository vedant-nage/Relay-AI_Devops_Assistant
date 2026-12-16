module.exports = {
  plugins: {
    tailwindcss: {
      content: ["./web/**/*.{html,jsx}"],
      corePlugins: { preflight: false },
    },
    autoprefixer: {},
  },
};
