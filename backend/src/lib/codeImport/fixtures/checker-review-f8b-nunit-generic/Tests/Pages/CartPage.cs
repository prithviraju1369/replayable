using NUnit.Framework;
using OpenQA.Selenium;

namespace Shop.Tests.Pages
{
    public class CartPage
    {
        private readonly IWebDriver _driver;
        public CartPage(IWebDriver driver) { _driver = driver; }

        public void Close()
        {
            _driver.FindElement(By.Id("close")).Click();
        }

        public void VerifyBadge<T>(T expected)
        {
            var badge = _driver.FindElement(By.Id("badge"));
            Assert.That(badge.Text, Is.EqualTo(expected.ToString()));
        }
    }
}
