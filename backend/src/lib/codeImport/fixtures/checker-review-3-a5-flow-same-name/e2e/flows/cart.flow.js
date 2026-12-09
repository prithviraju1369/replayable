export function createCartFlow(app) {
  return {
    async confirm() {
      await app.checkout.confirm();
    },
  };
}
