ParameterType(
  name: 'area',
  regexp: /header|footer/,
  transformer: ->(s) { s }
)

Given('I open the shop') do
  visit 'https://shop.example.com/'
end

When(%r{^I add (\d+) products?$}) do |n|
  n.to_i.times { click_button 'Add' }
end

When(%r{^I visit /cart/(\w+)$}) do |name|
  visit "https://shop.example.com/cart/#{name}"
end

Then('the {area} badge shows {int}') do |area, n|
  expect(page).to have_css("##{area} .badge", text: n.to_s)
end

Then('the cart badge shows {int}') do |n|
  expect(page).to have_css('#badge', text: n.to_s)
end
