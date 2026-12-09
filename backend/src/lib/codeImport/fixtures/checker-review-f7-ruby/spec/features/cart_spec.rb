require 'rails_helper'

feature 'Cart' do
  scenario 'adds a product' do
    visit '/'
    click_button 'Add'
    badge_shows 1
  end

  scenario 'adds two products' do
    visit '/'
    click_button 'Add'
    click_button 'Add'
    badge_shows 2
  end
end
