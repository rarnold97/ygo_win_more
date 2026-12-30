#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface ReplayWindow : NSObject <WKScriptMessageHandler, NSWindowDelegate, WKNavigationDelegate>
@property(nonatomic, strong) NSURL *source;
@end

@implementation ReplayWindow
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.mainFrame || ![message.frameInfo.request.URL.host isEqual:self.source.host] ||
        ![message.frameInfo.securityOrigin.protocol isEqual:@"https"] || ![message.body isKindOfClass:NSString.class]) return;
    NSData *body = [message.body dataUsingEncoding:NSUTF8StringEncoding];
    if (body.length > 8 * 1024 * 1024) {
        fprintf(stderr, "Replay exceeds the 8 MiB import limit.\n");
        exit(1);
    }
    [[NSFileHandle fileHandleWithStandardOutput] writeData:body];
    exit(0);
}
- (void)windowWillClose:(NSNotification *)notification { exit(2); }
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code == NSURLErrorCancelled) return;
    fprintf(stderr, "Replay page failed to load: %s\n", error.localizedDescription.UTF8String);
    exit(1);
}
@end

int main(int argc, const char **argv) {
    @autoreleasepool {
        if (argc != 3) return 1;
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        ReplayWindow *delegate = [ReplayWindow new];
        delegate.source = [NSURL URLWithString:@(argv[1])];
        NSString *script = [NSString stringWithContentsOfFile:@(argv[2]) encoding:NSUTF8StringEncoding error:nil];
        if (!script || ![delegate.source.scheme isEqual:@"https"] ||
            ![delegate.source.host isEqual:@"www.duelingbook.com"] || ![delegate.source.path isEqual:@"/replay"]) return 1;
        WKWebViewConfiguration *config = [WKWebViewConfiguration new];
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        [config.userContentController addScriptMessageHandler:delegate name:@"replay"];
        [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:script
            injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
        NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,1100,720)
            styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable
            backing:NSBackingStoreBuffered defer:NO];
        window.title = @"Win More — Complete DuelingBook verification to import automatically";
        window.delegate = delegate;
        WKWebView *view = [[WKWebView alloc] initWithFrame:window.contentView.bounds configuration:config];
        view.navigationDelegate = delegate;
        window.contentView = view;
        [window center];
        [window makeKeyAndOrderFront:nil];
        [app activateIgnoringOtherApps:YES];
        [view loadRequest:[NSURLRequest requestWithURL:delegate.source]];
        [app run];
    }
}
