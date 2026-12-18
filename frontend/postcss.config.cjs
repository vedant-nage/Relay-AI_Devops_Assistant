module.exports = {
  plugins: {
    tailwindcss: {
      content: ["./index.html", "./src/**/*.{html,jsx}"],
      corePlugins: { preflight: false },
    },
    autoprefixer: {},
  },
};
