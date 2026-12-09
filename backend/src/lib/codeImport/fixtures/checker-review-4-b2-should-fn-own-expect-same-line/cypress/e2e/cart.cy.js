describe('cart', () => {
  it('shows the total', () => {
    cy.visit('https://shop.example.com/');
    cy.get('#add').click();
    cy.get('#total').should(($el) => { expect($el).to.have.class('ready');
      expect($el.text()).to.equal('$10');
    });
  });
});
