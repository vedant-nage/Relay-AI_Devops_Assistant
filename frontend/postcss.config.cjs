module.exports = {
  plugins: {
    tailwindcss: {
      content: ["./index.html", "./src/**/*.{html,jsx,ts,tsx}"],
      darkMode: "class",
      corePlugins: { preflight: false },
      theme: {
        extend: {
          colors: Object.fromEntries(
            [
              "background",
              "foreground",
              "card",
              "muted",
              "muted-foreground",
              "border",
              "primary",
              "primary-foreground",
            ].map((name) => [name, "hsl(var(--" + name + "))"]),
          ),
          borderRadius: { lg: "var(--radius)" },
        },
      },
    },
    autoprefixer: {},
  },
};
