using NUnit.Framework;
using OpenQA.Selenium;
using OpenQA.Selenium.Chrome;
using Shop.Tests.Pages;

namespace Shop.Tests
{
    public class CartTests
    {
        private IWebDriver driver;

        [SetUp]
        public void Start() { driver = new ChromeDriver(); }

        [Test]
        public void AddsProduct()
        {
            driver.Navigate().GoToUrl("https://shop.example.com/");
            driver.FindElement(By.Id("add")).Click();
            new CartPage(driver).VerifyBadge("1");
            Assert.That(driver.Title, Does.Contain("Shop"));
        }

        [Test]
        public void AddsTwoProducts()
        {
            driver.Navigate().GoToUrl("https://shop.example.com/");
            driver.FindElement(By.Id("add")).Click();
            driver.FindElement(By.Id("add")).Click();
            new CartPage(driver).VerifyBadge("2");
        }
    }
}
