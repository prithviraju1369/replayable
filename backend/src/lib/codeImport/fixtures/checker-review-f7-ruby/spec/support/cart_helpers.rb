module CartHelpers
  def badge_shows(n)
    expect(page).to have_content("Cart (#{n})")
  end
end
